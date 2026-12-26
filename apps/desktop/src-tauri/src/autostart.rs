use tauri::WebviewWindow;

#[tauri::command]
pub fn login_startup(
    window: WebviewWindow,
    enabled: Option<bool>,
) -> Result<Option<bool>, &'static str> {
    if window.label() != "main" {
        return Err("invalid");
    }
    windows_login_startup(enabled)
}

#[cfg(windows)]
pub(crate) fn is_installed_path(executable: &std::path::Path) -> bool {
    executable.parent().is_some_and(|path| {
        path.join("uninstall.exe").is_file() && !path.join("portable.flag").is_file()
    })
}

#[cfg(windows)]
fn windows_login_startup(enabled: Option<bool>) -> Result<Option<bool>, &'static str> {
    let executable = std::env::current_exe().map_err(|_| "startup")?;
    if !is_installed_path(&executable) {
        return Ok(None);
    }
    if !executable
        .to_str()
        .is_some_and(|path| path.encode_utf16().count() <= 258)
    {
        return Err("startup");
    }
    registration::configure("com.informigados.focivelo", &executable, enabled)
        .map(Some)
        .map_err(|_| "startup")
}

#[cfg(not(windows))]
fn windows_login_startup(_enabled: Option<bool>) -> Result<Option<bool>, &'static str> {
    Ok(None)
}

#[cfg(windows)]
mod registration {
    use std::path::Path;
    use windows_registry::{CURRENT_USER, Result};

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    fn missing(code: i32) -> bool {
        matches!(code as u32, 0x8007_0002 | 0x8007_0003)
    }

    pub fn configure(name: &str, executable: &Path, enabled: Option<bool>) -> Result<bool> {
        let command = format!("\"{}\"", executable.display());
        match enabled {
            Some(true) => CURRENT_USER.create(RUN)?.set_string(name, &command)?,
            Some(false) => match CURRENT_USER
                .options()
                .write()
                .open(RUN)
                .and_then(|key| key.remove_value(name))
            {
                Ok(()) => {}
                Err(error) if missing(error.code().0) => {}
                Err(error) => return Err(error),
            },
            None => {}
        }
        match CURRENT_USER.open(RUN).and_then(|key| key.get_string(name)) {
            Ok(entry) => Ok(entry == command),
            Err(error) if missing(error.code().0) => Ok(false),
            Err(error) => Err(error),
        }
    }

    #[cfg(test)]
    #[test]
    fn registration_is_opt_in_and_removable_for_the_current_user() {
        struct TestEntry(String);
        impl Drop for TestEntry {
            fn drop(&mut self) {
                let _ = configure(&self.0, Path::new(""), Some(false));
            }
        }
        let entry = TestEntry(format!("Focivelo-autostart-test-{}", std::process::id()));
        let executable = std::env::current_exe().unwrap();
        assert!(!configure(&entry.0, &executable, None).unwrap());
        assert!(configure(&entry.0, &executable, Some(true)).unwrap());
        assert!(configure(&entry.0, &executable, None).unwrap());
        assert!(!configure(&entry.0, &executable, Some(false)).unwrap());
    }
}
