use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Contrast {
    #[default]
    System,
    Standard,
    High,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextScale {
    #[default]
    Normal,
    Large,
    ExtraLarge,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Backdrop {
    #[default]
    Plain,
    Soft,
    Custom,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CounterEffect {
    #[default]
    Sweep,
    Steps,
    Fade,
    Still,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Appearance {
    pub contrast: Contrast,
    pub text_scale: TextScale,
    pub backdrop: Backdrop,
    pub timer_shortcut: bool,
    pub counter_effect: CounterEffect,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            contrast: Contrast::System,
            text_scale: TextScale::Normal,
            backdrop: Backdrop::Plain,
            timer_shortcut: true,
            counter_effect: CounterEffect::default(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WidgetLayout {
    #[default]
    Horizontal,
    Circular,
    Bar,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WidgetSize {
    Small,
    #[default]
    Standard,
    Large,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WidgetPosition {
    #[default]
    Automatic,
    Centered,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WidgetSurface {
    #[default]
    Solid,
    Translucent,
    Floating,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct WidgetPreferences {
    pub layout: WidgetLayout,
    pub size: WidgetSize,
    pub position: WidgetPosition,
    pub pinned: bool,
    pub surface: WidgetSurface,
}

impl Default for WidgetPreferences {
    fn default() -> Self {
        Self {
            layout: WidgetLayout::Horizontal,
            size: WidgetSize::Standard,
            position: WidgetPosition::Automatic,
            pinned: true,
            surface: WidgetSurface::default(),
        }
    }
}
