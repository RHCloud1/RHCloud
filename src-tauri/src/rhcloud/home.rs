//! Up to 1.0.9 RHCloud kept its files in the folder of an official Clash Verge. What the user chose
//! in RHCloud is taken over from there, once; everything else is created or downloaded again.

use crate::{
    config::IVerge,
    utils::{dirs, help},
};
use clash_verge_logging::{Type, logging};
use smartstring::alias::String;
use std::path::{Path, PathBuf};

const SHARED_DIR: &str = "io.github.clash-verge-rev.clash-verge-rev";
pub const SECRETS_FILE: &str = "rhcloud.dat";

/// The settings that RHCloud offers; the file may also hold those of a Clash Verge.
#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct Choices {
    theme_mode: Option<String>,
    enable_auto_launch: Option<bool>,
    enable_silent_start: Option<bool>,
    enable_system_proxy: Option<bool>,
    enable_tun_mode: Option<bool>,
}

pub fn shared_file(name: &str) -> Option<PathBuf> {
    Some(dirs::app_home_dir().ok()?.with_file_name(SHARED_DIR).join(name))
}

/// What the settings file starts with when there is none yet.
pub async fn first_settings() -> IVerge {
    let settings = IVerge::template();
    let Some(choices) = previous_choices().await else {
        return settings;
    };
    logging!(info, Type::Setup, "taking over the settings of an earlier RHCloud");
    IVerge {
        theme_mode: choices.theme_mode.or(settings.theme_mode),
        enable_auto_launch: choices.enable_auto_launch,
        enable_silent_start: choices.enable_silent_start,
        enable_system_proxy: choices.enable_system_proxy,
        enable_tun_mode: choices.enable_tun_mode,
        ..settings
    }
}

async fn previous_choices() -> Option<Choices> {
    let ours = shared_file(SECRETS_FILE)?.exists() || has_our_profile(&shared_file(dirs::PROFILE_YAML)?).await;
    if !ours {
        return None;
    }
    help::read_yaml(&shared_file(dirs::VERGE_CONFIG)?).await.ok()
}

/// Tells an earlier RHCloud apart from a Clash Verge that has always been on its own.
async fn has_our_profile(profiles: &Path) -> bool {
    let text = tokio::fs::read_to_string(profiles).await.unwrap_or_default();
    text.lines()
        .any(|line| line.trim_start_matches(['-', ' ']).trim_end() == "name: RHCloud")
}
