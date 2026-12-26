# 📝 Changelog

## 🚀 1.4.0

- Schedule recurring tasks on selected weekdays and review batch archive or restore actions.
- See daily goal progress in Focus and filter Statistics, comparisons, history, and CSV by context and recording source.
- Preview counter effects in Appearance and choose progress sounds every quarter or only halfway, with an option to play them only during focus stages.
- Center the mini timer from its screen position settings. The update check now distinguishes the signed channel from downloads.
- Upgrade SQLite, IndexedDB, and JSON backup to schema 5. Earlier backups remain supported.

## 🚀 1.3.2

- Give the horizontal and bar progress indicators more clearance from the start and pause controls. Add matching clearance below the circular dial.

## 🚀 1.3.1

- Balance the horizontal mini timer at every size. The pin and close controls sit beside a larger readout, with the labeled start/pause control, status, and progress beneath it.

## 🚀 1.3.0

- Search task notes, filter by priority, and see due and overdue tasks in Today alongside planned work.
- Manage one-level checklists and daily or weekly recurrence. Complete or skip an occurrence to make the next one available.
- Compare estimated and recorded focus per task and see focus totals by project. History retains task and project labels after edits or deletion.
- Log focus outside the timer, with separate labels in history and CSV. Manual entries are excluded from adaptive suggestions.
- Correct or delete manual focus entries. Browse paginated tasks and sessions, search task details, and save a sorting order or reorder tasks manually by dragging or using the move buttons.
- Set an optional daily goal in My Rhythm using focus minutes or completed timer sessions.
- Choose a continuous ring, progress milestones, gentle digit fade, or a motionless counter. Motion effects respect accessibility preferences.
- Move the mini timer by dragging its readout and choose a solid, translucent, or transparent surface. Automatic placement remembers the last position.
- Add three original offline cues, Ceramic, Frosted Crystal, and Felt.
- Export a local copy for MCP queries and approve task proposals through More.
- Upgrade the SQLite and IndexedDB stores and restore earlier JSON backups.

## 🚀 1.2.0

### ✨ Added

- On-demand updates in **More** for the installed Windows x64 edition, with signature verification, a restart after installation, and a manual download path for the portable edition.

### 🛠️ Improved

- The Today cards and Statistics add matching icons and clearer emphasis for each metric. My Rhythm separates focus and break goals with labelled indicators and dividers.
- Session history distinguishes focus from breaks, with improved readability at small widths and larger text sizes.
- Hosted Windows CI exercises the desktop app through Windows UI Automation and builds the installer and portable packages. The complete Playwright desktop suite remains available on Windows with working WebView2 DevTools.

## 🚀 1.1.0

### ✨ Added

- Three offline timer sounds with per-event selection and preview. Import your own short MP3, PCM WAV, M4A, or OGG cue where the device supports the format.
- Confirmed deletion of archived tasks, with linked sessions preserved in the history, and a shortcut to clear task filters.
- A localized footer with the current year and the INformigados website.

### 🛠️ Improved

- Panels use the available workspace width. Task filters and section links stay on one line and can scroll within narrow layouts.
- Windows CI checks for the WebView2 Runtime before running the desktop suite and reports more useful startup errors.

## 🚀 1.0.0

### ✨ Added

- European Portuguese and Spanish interfaces, including desktop notifications and tray controls.
- An About section with project information, contributor portraits, and repository links.
- Desktop focus timer with presets, a count-up mode, task links, and a synchronized mini timer.
- Horizontal, circular, and bar mini timer layouts with saved size, placement, and pinning.
- Display preferences for background, contrast, text size, and the Space timer shortcut.
- Settings section links, an appearance reset, and offline help, version information, release notes, and the MIT license.
- Native full screen in desktop focus mode.
- Local import, compression, and removal of personal background images.
- Optional sign-in startup for the Windows installer edition.
- Local WAV cues for starting and ending focus and breaks, optional progress milestones, and per-event controls.
- Today planning with projects, tags, estimates, and filters.
- Session history, optional feedback, weekly goals by context, and reviewable rhythm suggestions.
- Date-range statistics, comparisons, CSV export, and JSON backup and restore.
- Offline-capable PWA with a shared Rust engine and local browser storage.
- Public project documentation, contribution guidance, a security policy, and an MIT license.

### 🛠️ Improved

- Refined visual hierarchy, spacing, focus controls, and mobile navigation while retaining the Focivelo identity.
- Closing the main window keeps the timer running when the system tray is available. Quit from the tray pauses the timer, saves its state, and closes the app.
- Timer recovery after an interrupted session and consistent state across desktop windows.
- Compatibility with earlier backup formats and local SQLite and IndexedDB data.
- Keyboard navigation, accessible control labels, and compact layouts in all four languages.
- Phase and status announcements, forced system colors, and focus restoration when the mini timer closes.
