use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, WebviewWindow};

#[derive(Default)]
pub(crate) struct UpdateGate {
    applying: AtomicBool,
    #[cfg(windows)]
    request: AtomicBool,
}

impl UpdateGate {
    pub(crate) fn allows_changes(&self) -> bool {
        !self.applying.load(Ordering::Acquire)
    }
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(crate) enum Availability {
    Manual,
    #[cfg(windows)]
    Current,
    #[cfg(windows)]
    Available {
        version: String,
        automatic: bool,
    },
}

#[tauri::command]
pub(crate) async fn check_update(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Availability, &'static str> {
    if window.label() != "main" {
        return Err("update_unavailable");
    }
    #[cfg(windows)]
    if cfg!(target_arch = "x86_64") {
        return Ok(match windows::available(&app).await? {
            None => Availability::Current,
            Some(update) => Availability::Available {
                version: update.version,
                automatic: windows::installed(),
            },
        });
    }
    let _ = app;
    Ok(Availability::Manual)
}

#[tauri::command]
pub(crate) async fn install_update(
    app: AppHandle,
    window: WebviewWindow,
    version: String,
) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("update_unavailable");
    }
    #[cfg(windows)]
    if cfg!(target_arch = "x86_64") && windows::installed() {
        return windows::install(&app, &version).await;
    }
    let _ = (app, version);
    Err("update_unavailable")
}

#[cfg(windows)]
mod windows {
    use super::*;
    use crate::{Desktop, autostart::is_installed_path};
    use focus_core::Status;
    use std::time::Duration;
    use tauri::Manager;
    use tauri_plugin_updater::{Update, UpdaterExt};

    struct HeldFlag<'a>(&'a AtomicBool);

    impl<'a> HeldFlag<'a> {
        fn enter(flag: &'a AtomicBool) -> Result<Self, &'static str> {
            flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
                .map(|_| Self(flag))
                .map_err(|_| "update_busy")
        }
    }

    impl Drop for HeldFlag<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release);
        }
    }

    pub(super) fn installed() -> bool {
        std::env::current_exe().is_ok_and(|path| is_installed_path(&path))
    }

    fn official_installer(url: &tauri::Url, version: &str) -> bool {
        url.scheme() == "https"
            && url.host_str() == Some("github.com")
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.path()
                == format!(
                    "/informigados/focivelo/releases/download/v{version}/Focivelo_{version}_x64-setup.exe"
                )
    }

    pub(super) async fn available(app: &AppHandle) -> Result<Option<Update>, &'static str> {
        let update = app
            .updater_builder()
            .configure_client(|client| client.https_only(true).timeout(Duration::from_secs(45)))
            .build()
            .map_err(|_| "update_unavailable")?
            .check()
            .await
            .map_err(|_| "update_check_failed")?;
        if update
            .as_ref()
            .is_some_and(|release| !official_installer(&release.download_url, &release.version))
        {
            return Err("update_check_failed");
        }
        Ok(update)
    }

    fn require_ready(state: &Desktop) -> Result<(), &'static str> {
        let runtime = state.runtime.lock().map_err(|_| "update_install_failed")?;
        if runtime.data().timer.status != Status::Ready {
            return Err("update_timer_busy");
        }
        Ok(())
    }

    pub(super) async fn install(app: &AppHandle, expected: &str) -> Result<(), &'static str> {
        let state = app.state::<Desktop>();
        let _request = HeldFlag::enter(&state.updates.request)?;
        require_ready(&state)?;
        let update = available(app)
            .await?
            .filter(|release| release.version == expected)
            .ok_or("update_changed")?;
        let bytes = update
            .download(|_, _| {}, || {})
            .await
            .map_err(|_| "update_install_failed")?;

        // Claim the installation while holding the same lock all timer writers use.
        let _applying = {
            let runtime = state.runtime.lock().map_err(|_| "update_install_failed")?;
            if runtime.data().timer.status != Status::Ready {
                return Err("update_timer_busy");
            }
            HeldFlag::enter(&state.updates.applying)?
        };
        tauri::async_runtime::spawn_blocking(move || update.install(bytes))
            .await
            .map_err(|_| "update_install_failed")?
            .map_err(|_| "update_install_failed")
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn only_the_expected_https_windows_installer_is_accepted() {
            let installer = "https://github.com/informigados/focivelo/releases/download/v1.3.0/Focivelo_1.3.0_x64-setup.exe";
            assert!(official_installer(&installer.parse().unwrap(), "1.3.0"));
            assert!(!official_installer(&installer.parse().unwrap(), "1.2.0"));
            for invalid in [
                installer.replace("https://", "http://"),
                installer.replace("github.com", "github.com.example.org"),
                installer.replace("focivelo/releases", "another-app/releases"),
                format!("{installer}?other=1"),
            ] {
                assert!(!official_installer(&invalid.parse().unwrap(), "1.3.0"));
            }
        }

        #[test]
        fn an_install_reservation_excludes_another_and_releases_on_failure() {
            let gate = UpdateGate::default();
            let guard = HeldFlag::enter(&gate.applying).unwrap();
            assert!(!gate.allows_changes());
            assert!(HeldFlag::enter(&gate.applying).is_err());
            drop(guard);
            assert!(gate.allows_changes());
        }

        #[test]
        #[ignore = "requires the signed Windows release artifacts"]
        fn signed_release_artifacts_reject_tampering_and_relabeling() {
            use std::{fs, path::PathBuf};
            use tauri::test::{mock_builder, mock_context, noop_assets};

            let directory = PathBuf::from(std::env::var_os("FOCIVELO_SIGNED_ARTIFACTS").unwrap());
            let manifest: serde_json::Value =
                serde_json::from_slice(&fs::read(directory.join("latest.json")).unwrap()).unwrap();
            let version = manifest["version"].as_str().unwrap();
            let mut bytes =
                fs::read(directory.join(format!("Focivelo_{version}_x64-setup.exe"))).unwrap();
            let config: serde_json::Value =
                serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
            let app = mock_builder()
                .plugin(
                    tauri_plugin_updater::Builder::new()
                        .pubkey(config["plugins"]["updater"]["pubkey"].as_str().unwrap())
                        .build(),
                )
                .build(mock_context(noop_assets()))
                .unwrap();
            let updater = app
                .updater_builder()
                .endpoints(vec![
                    config["plugins"]["updater"]["endpoints"][0]
                        .as_str()
                        .unwrap()
                        .parse()
                        .unwrap(),
                ])
                .unwrap()
                .build()
                .unwrap();
            let update = updater.restore_update(manifest.clone()).unwrap().unwrap();
            assert!(official_installer(&update.download_url, version));
            update.verify(&bytes).unwrap();

            let mut relabeled = manifest;
            relabeled["version"] = "99.0.0".into();
            let relabeled = updater.restore_update(relabeled).unwrap().unwrap();
            assert!(matches!(
                relabeled.verify(&bytes),
                Err(tauri_plugin_updater::Error::SignedVersionMismatch { .. })
            ));
            bytes[0] ^= 1;
            assert!(update.verify(&bytes).is_err());
        }
    }
}
