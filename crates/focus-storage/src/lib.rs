use focus_core::{Action, Clock, Data, Engine, Session, Snapshot, encode_backup};
use fs2::FileExt;
use rusqlite::{Connection, OptionalExtension, params};
use std::{
    fs::{self, File, OpenOptions},
    path::Path,
    time::Duration,
};

type StorageResult<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
const DATABASE_VERSION: u32 = 4;

pub struct Store {
    db: Connection,
    _lock: File,
}

impl Store {
    pub fn open(directory: &Path) -> StorageResult<Self> {
        let mut options = fs::DirBuilder::new();
        options.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            options.mode(0o700);
        }
        options.create(directory)?;
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(directory.join(".focivelo-lock"))?;
        FileExt::try_lock_exclusive(&lock)?;

        let mut db = Connection::open(directory.join("focivelo.sqlite3"))?;
        db.busy_timeout(Duration::from_secs(3))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "foreign_keys", true)?;
        db.pragma_update(None, "synchronous", "FULL")?;
        let version: u32 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
        if version > DATABASE_VERSION {
            return Err("unsupported database version".into());
        }
        if version < DATABASE_VERSION {
            let tx = db.transaction()?;
            if version == 0 {
                tx.execute_batch(
                    "CREATE TABLE app_state (
                    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                    revision INTEGER NOT NULL CHECK (revision >= 0),
                    payload TEXT NOT NULL CHECK (json_valid(payload))
                );
                CREATE TABLE sessions (
                    id INTEGER PRIMARY KEY CHECK (id > 0),
                    payload TEXT NOT NULL CHECK (json_valid(payload))
                );",
                )?;
            }
            tx.pragma_update(None, "user_version", DATABASE_VERSION)?;
            tx.commit()?;
        }
        Ok(Self { db, _lock: lock })
    }

    pub fn load(&self) -> StorageResult<Data> {
        let encoded: Option<String> = self
            .db
            .query_row(
                "SELECT payload FROM app_state WHERE singleton = 1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        let mut data: Data = encoded
            .as_deref()
            .map(serde_json::from_str)
            .transpose()?
            .unwrap_or_default();
        let mut stmt = self
            .db
            .prepare("SELECT payload FROM sessions ORDER BY id")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for row in rows {
            data.sessions.push(serde_json::from_str::<Session>(&row?)?);
        }
        Ok(data)
    }

    fn save<'a>(
        &mut self,
        data: &Data,
        sessions: impl IntoIterator<Item = &'a Session>,
    ) -> StorageResult<()> {
        let tx = self.db.transaction()?;
        Self::write_state(&tx, data)?;
        for entry in sessions {
            Self::write_session(&tx, entry)?;
        }
        tx.commit()?;
        Ok(())
    }

    fn replace(&mut self, data: &Data) -> StorageResult<()> {
        let tx = self.db.transaction()?;
        Self::write_state(&tx, data)?;
        tx.execute("DELETE FROM sessions", [])?;
        for session in &data.sessions {
            Self::write_session(&tx, session)?;
        }
        tx.commit()?;
        Ok(())
    }

    fn remove_session(&mut self, data: &Data, id: u64) -> StorageResult<()> {
        let tx = self.db.transaction()?;
        Self::write_state(&tx, data)?;
        tx.execute("DELETE FROM sessions WHERE id = ?1", [i64::try_from(id)?])?;
        tx.commit()?;
        Ok(())
    }

    fn write_state(tx: &rusqlite::Transaction<'_>, data: &Data) -> StorageResult<()> {
        let mut state = data.clone();
        state.sessions.clear();
        tx.execute(
            "INSERT INTO app_state VALUES (1, ?1, ?2)
             ON CONFLICT(singleton) DO UPDATE SET revision = excluded.revision, payload = excluded.payload",
             params![i64::try_from(state.revision)?, serde_json::to_string(&state)?],
        )?;
        Ok(())
    }

    fn write_session(tx: &rusqlite::Transaction<'_>, entry: &Session) -> StorageResult<()> {
        tx.execute(
            "INSERT INTO sessions VALUES (?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
            params![i64::try_from(entry.id)?, serde_json::to_string(entry)?],
        )?;
        Ok(())
    }
}

pub struct Runtime {
    store: Store,
    engine: Engine,
}

impl Runtime {
    pub fn open(path: &Path) -> StorageResult<Self> {
        let mut store = Store::open(path)?;
        let mut data = store.load()?;
        let attributed = data.backfill_attribution();
        let revision = data.revision;
        let engine = Engine::restore(data);
        if attributed {
            store.replace(&engine.data)?;
        } else if engine.data.revision != revision {
            store.save(&engine.data, None)?;
        }
        Ok(Self { store, engine })
    }

    pub fn data(&self) -> &Data {
        &self.engine.data
    }

    pub fn snapshot(&self, clock: Clock) -> Snapshot {
        self.engine.snapshot(clock)
    }

    pub fn tick(&mut self, now: Clock) -> Result<bool, &'static str> {
        if !self.engine.needs_transition(now) {
            self.engine.tick(now);
            return Ok(false);
        }
        let mut next = self.engine.clone();
        let finished = next.tick(now);
        if next.data.revision != self.engine.data.revision {
            let session = finished
                .then(|| next.data.sessions.last().map(|s| s.id))
                .flatten();
            self.commit(next, session)?;
        } else {
            self.engine = next;
        }
        Ok(finished)
    }

    pub fn dispatch(
        &mut self,
        action: Action,
        expected: u64,
        now: Clock,
    ) -> Result<Snapshot, &'static str> {
        if expected != self.data().revision {
            return Err("stale");
        }
        let mut next = self.engine.clone();
        let previous = next.data.sessions.len();
        let deleted_task = match &action {
            Action::DeleteTask { id } => Some(*id),
            _ => None,
        };
        let edited_session = match &action {
            Action::Rate { id, .. } | Action::EditManualFocus { id, .. } => Some(*id),
            _ => None,
        };
        let removed_session = match &action {
            Action::DeleteManualFocus { id } => Some(*id),
            _ => None,
        };
        next.apply(action, now)?;
        if let Some(id) = deleted_task {
            let detached = self
                .engine
                .data
                .sessions
                .iter()
                .zip(&next.data.sessions)
                .filter_map(|(before, after)| (before.task_id == Some(id)).then_some(after));
            self.store
                .save(&next.data, detached)
                .map_err(|_| "storage")?;
            self.engine = next;
        } else if let Some(id) = removed_session {
            self.store
                .remove_session(&next.data, id)
                .map_err(|_| "storage")?;
            self.engine = next;
        } else {
            let session = edited_session.or_else(|| next.data.sessions.get(previous).map(|s| s.id));
            self.commit(next, session)?;
        }
        Ok(self.snapshot(now))
    }

    pub fn wake_after(&self, clock: Clock) -> Option<u64> {
        self.engine.wake_after(clock)
    }

    pub fn display_seconds(&self, clock: Clock) -> u64 {
        let elapsed = self.engine.elapsed(clock);
        self.engine
            .planned(self.data().timer.phase)
            .map_or(elapsed / 1_000, |p| {
                p.saturating_sub(elapsed).div_ceil(1_000)
            })
    }

    pub fn export(&self) -> Result<String, &'static str> {
        encode_backup(self.data())
    }

    pub fn restore_backup(
        &mut self,
        input: &str,
        expected: u64,
        now: Clock,
    ) -> Result<Snapshot, &'static str> {
        let next = self.engine.replacement(input, expected)?;
        self.store.replace(&next.data).map_err(|_| "storage")?;
        self.engine = next;
        Ok(self.snapshot(now))
    }

    fn commit(&mut self, next: Engine, session: Option<u64>) -> Result<(), &'static str> {
        let entry = session.and_then(|id| next.data.sessions.iter().find(|s| s.id == id));
        self.store.save(&next.data, entry).map_err(|_| "storage")?;
        self.engine = next;
        Ok(())
    }
}
