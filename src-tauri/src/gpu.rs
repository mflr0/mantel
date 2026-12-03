//! What draws Mantel's page. With no screen at startup, as on a PC streamed to another device,
//! the WebView can fall back to drawing in software, and every animated layer then costs the
//! processor a full redraw per frame.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Renderer {
    Hardware,
    Software,
    /// The page couldn't name it, as when WebGL is off.
    Unknown,
}

impl Renderer {
    pub fn label(self) -> &'static str {
        match self {
            Renderer::Hardware => "hardware",
            Renderer::Software => "software",
            Renderer::Unknown => "unknown",
        }
    }
}

/// Sorts the renderer WebGL names. Chromium's own (SwiftShader), Windows' (WARP, which calls
/// itself the Microsoft Basic Render Driver) and Mesa's (llvmpipe, softpipe) draw in software.
/// The masked names a browser gives instead of the real one say nothing either way.
pub fn sort(name: &str) -> Renderer {
    let name = name.trim().to_lowercase();
    if matches!(name.as_str(), "" | "webkit webgl" | "webkit" | "mozilla") {
        return Renderer::Unknown;
    }
    // Whole words for the short ones, so a card whose name merely contains them isn't caught.
    let words: Vec<&str> = name.split(|c: char| !c.is_ascii_alphanumeric()).collect();
    let software = ["swiftshader", "microsoft basic render driver", "llvmpipe", "softpipe"].iter().any(|s| name.contains(s))
        || words.iter().any(|w| matches!(*w, "warp" | "software"));
    if software { Renderer::Software } else { Renderer::Hardware }
}

/// Screens Windows has on the desktop now; a PC streamed with nobody connected may have none.
#[cfg(windows)]
pub fn displays() -> Option<u32> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CMONITORS};
    u32::try_from(unsafe { GetSystemMetrics(SM_CMONITORS) }).ok()
}

#[cfg(not(windows))]
pub fn displays() -> Option<u32> {
    None
}

/// The screen count for the log.
pub fn displays_label() -> String {
    displays().map_or("unknown".into(), |n| n.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_renderers_by_what_draws() {
        let software = [
            "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
            "Google SwiftShader",
            "ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "ANGLE (Microsoft, WARP Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "llvmpipe (LLVM 15.0.6, 256 bits)",
            "Mesa softpipe",
        ];
        for name in software {
            assert_eq!(sort(name), Renderer::Software, "{name}");
        }
        let hardware = [
            "ANGLE (AMD, AMD Radeon RX 7600 (0x00007480) Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "ANGLE (AMD, AMD Radeon(TM) 890M Graphics (0x0000150E) Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "Apple M2",
        ];
        for name in hardware {
            assert_eq!(sort(name), Renderer::Hardware, "{name}");
        }
        assert_eq!(sort(""), Renderer::Unknown);
        assert_eq!(sort("  "), Renderer::Unknown);
        // What WebGL answers without its debug extension hides the real renderer.
        assert_eq!(sort("WebKit WebGL"), Renderer::Unknown);
        assert_eq!(sort("Mozilla"), Renderer::Unknown);
    }
}
