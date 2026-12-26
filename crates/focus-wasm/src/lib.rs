use focus_core::{Action, Clock, Data, Engine, encode_backup};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Default)]
pub struct BrowserEngine(Engine);

#[wasm_bindgen]
impl BrowserEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(persisted: Option<String>) -> Result<BrowserEngine, JsValue> {
        let data = match persisted {
            Some(json) => serde_json::from_str::<Data>(&json).map_err(|_| "storage")?,
            None => Data::default(),
        };
        Ok(Self(Engine::restore(data)))
    }

    pub fn snapshot(&self, mono: f64, utc: f64) -> Result<String, JsValue> {
        serde_json::to_string(&self.0.snapshot(clock(mono, utc))).map_err(|_| "storage".into())
    }

    pub fn revision(&self) -> f64 {
        self.0.data.revision as f64
    }

    pub fn checkpoint(&self) -> Result<String, JsValue> {
        serde_json::to_string(&self.0.data).map_err(|_| "storage".into())
    }

    pub fn export_backup(&self) -> Result<String, JsValue> {
        Ok(encode_backup(&self.0.data)?)
    }

    pub fn needs_transition(&self, mono: f64, utc: f64) -> bool {
        self.0.needs_transition(clock(mono, utc))
    }

    pub fn tick(&mut self, mono: f64, utc: f64) {
        self.0.tick(clock(mono, utc));
    }

    pub fn wake_after(&self, mono: f64, utc: f64) -> Option<u32> {
        self.0.wake_after(clock(mono, utc)).map(|ms| ms as u32)
    }

    pub fn fork(&self) -> Self {
        Self(self.0.clone())
    }

    pub fn dispatch(
        &mut self,
        input: &str,
        expected: f64,
        mono: f64,
        utc: f64,
    ) -> Result<(), JsValue> {
        if expected != self.revision() {
            return Err("stale".into());
        }
        let action = serde_json::from_str::<Action>(input).map_err(|_| "invalid")?;
        Ok(self.0.apply(action, clock(mono, utc))?)
    }

    pub fn replace(&mut self, input: &str, expected: f64) -> Result<(), JsValue> {
        if expected != self.revision() {
            return Err("stale".into());
        }
        self.0 = self.0.replacement(input, self.0.data.revision)?;
        Ok(())
    }
}

fn clock(mono: f64, utc: f64) -> Clock {
    Clock {
        mono: mono as u64,
        utc: utc as i64,
    }
}
