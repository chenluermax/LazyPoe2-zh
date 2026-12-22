//! Copies the hovered item's text from Path of Exile 2.
//!
//! GGG compliance: one user key press triggers the game's own item copy (Ctrl+C, advanced text
//! included; sent once more only when the first copy produced nothing), and the clipboard is read
//! once: "Reading from the screen or clipboard may only be performed once per manual key press."
//! We never read game memory or network traffic; the only data source is the clipboard.
//!
//! The copy is detected with Windows' clipboard sequence number, which goes up whenever
//! anything is copied: checking it doesn't read the clipboard. Only once it changed is the
//! text read, a single time. Nothing is saved, cleared or put back: after a check the item's
//! text stays on the clipboard, as after the game's own Ctrl + C.

use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::GetLastError;
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC, SendInput, VIRTUAL_KEY, VK_C, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_LSHIFT,
    VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_SHIFT,
};

use crate::win::is_key_down;

const COPY_TIMEOUT: Duration = Duration::from_millis(1000);
/// How long the first Ctrl+C (sent as Exiled Exchange 2 does, with the shortcut's Alt still down)
/// gets before the held modifiers are let go and Ctrl+C is sent once more.
const FIRST_ATTEMPT: Duration = Duration::from_millis(350);
/// How often the sequence number (not the clipboard) is checked.
const SEQUENCE_POLL: Duration = Duration::from_millis(10);
/// Once the number moved, how long it must hold still (the game done writing) before the one read.
const SETTLE: Duration = Duration::from_millis(60);
/// Longest rejected clipboard text kept in the explicit problem report.
const MAX_DEBUG_CLIPBOARD_CHARS: usize = 8000;

fn has_item_header(line: &str, label: &str) -> bool {
    line.strip_prefix(label).is_some_and(|rest| {
        let rest = rest.trim_start();
        rest.starts_with(':') || rest.starts_with('：')
    })
}

/// True when the clipboard text begins with an item class header in a supported game language.
fn looks_like_item_text(text: &str) -> bool {
    let first = text
        .trim_start_matches(|c: char| c.is_whitespace() || matches!(c, '\u{feff}' | '\u{200b}'))
        .lines()
        .next()
        .unwrap_or_default()
        .trim();
    has_item_header(first, "Item Class")
        || has_item_header(first, "Classe d'objet")
        || has_item_header(first, "Classe d’objet")
        || has_item_header(first, "Clase de objeto")
        || has_item_header(first, "物品種類")
        || has_item_header(first, "物品類別")
        || has_item_header(first, "物品种类")
        || has_item_header(first, "物品类别")
}

/// Sends Ctrl+C to the game and returns the copied item text (one clipboard read).
pub fn copy_hovered_item(shortcut_keys: &[u16]) -> Result<String, String> {
    // SAFETY: plain Windows call, no arguments.
    let before = unsafe { GetClipboardSequenceNumber() };

    crate::hotkeys::forget_released_keys();
    release_held(shortcut_keys)?;
    crate::debug::line(format!(
        "[copy] modifier state before Ctrl+C: Ctrl={}, Alt={}, Shift={}",
        is_key_down(VK_CONTROL),
        is_key_down(VK_MENU),
        is_key_down(VK_SHIFT)
    ));
    // First attempt, as Exiled Exchange 2 does: Ctrl+C while the shortcut's own modifiers stay
    // down. Releasing Alt first makes the game re-render the item's tooltip, and the tooltip can
    // be gone by the time the copy arrives.
    send_copy(false)?;

    let started = Instant::now();
    // SAFETY: as above.
    let mut seen = wait_for_change(before, started + FIRST_ATTEMPT);
    if seen == before {
        crate::debug::line(format!(
            "[copy] no clipboard change {} ms after Ctrl+C with the shortcut's modifiers held; releasing Alt/Shift and sending Ctrl+C again (sequence {before})",
            FIRST_ATTEMPT.as_millis()
        ));
        // Some items ignore the chord while Alt is down: let the held modifiers go and press
        // plain Ctrl+C once more. The clipboard is still read only once, at the end.
        send_copy(true)?;
        seen = wait_for_change(before, started + COPY_TIMEOUT);
    }
    if seen == before {
        crate::log::line(format!(
            "Mod check: the game copied nothing in {} ms after Ctrl+C was sent twice (once with the shortcut's modifiers held, once released; sequence {before}). Check the cursor is over an item; if the game runs as administrator, run LazyPoe2 as administrator too.",
            COPY_TIMEOUT.as_millis()
        ));
        return Err("No item text on the clipboard (is the cursor over an item?)".to_string());
    }
    // The game may write in several steps (a long unique): wait until the number holds still.
    let mut still = Instant::now();
    while still.elapsed() < SETTLE && started.elapsed() < COPY_TIMEOUT * 2 {
        sleep(SEQUENCE_POLL);
        // SAFETY: as above.
        let now = unsafe { GetClipboardSequenceNumber() };
        if now != seen {
            seen = now;
            still = Instant::now();
        }
    }

    // The one read of this key press.
    let text = arboard::Clipboard::new().and_then(|mut c| c.get_text()).map_err(|e| format!("The clipboard couldn't be read ({e})"))?;
    if looks_like_item_text(&text) {
        crate::log::line(format!("Mod check: copied in {} ms ({} lines).", started.elapsed().as_millis(), text.lines().count()));
        Ok(text)
    } else {
        // The normal log only keeps its size (the clipboard may hold anything); the explicit
        // "Record a problem" report keeps the text so a copy format mismatch can be diagnosed.
        let characters = text.chars().count();
        let lines = text.lines().count();
        crate::log::line(format!(
            "Mod check: clipboard text is not a recognised item ({characters} characters, {lines} lines). Start \"Record a problem\" in Options > About, retry, then copy the report to see its text."
        ));
        if crate::debug::on() {
            let preview: String = text.chars().take(MAX_DEBUG_CLIPBOARD_CHARS).collect();
            crate::debug::line(format!(
                "[copy] rejected clipboard text ({characters} characters, {lines} lines{}):\n{preview}",
                if characters > MAX_DEBUG_CLIPBOARD_CHARS { ", truncated" } else { "" }
            ));
        }
        Err(format!("The game copied something that isn't an item's text ({characters} characters)"))
    }
}

/// Waits until the clipboard sequence number moves or `deadline` passes; checks the number only.
fn wait_for_change(before: u32, deadline: Instant) -> u32 {
    // SAFETY: plain Windows call, no arguments.
    let mut seen = unsafe { GetClipboardSequenceNumber() };
    while seen == before && Instant::now() < deadline {
        sleep(SEQUENCE_POLL);
        // SAFETY: as above.
        seen = unsafe { GetClipboardSequenceNumber() };
    }
    seen
}

/// Time between the injected key events. Sent all at once, the game (which reads the keyboard
/// once per frame) can miss the Alt release: it then believes Alt is still held and leaves the
/// item's detailed tooltip open and stuck. Same keys, same single copy, just spaced out.
pub(crate) const KEY_GAP: Duration = Duration::from_millis(25);

/// Releases the shortcut's own key if the user still holds it (key-up only, nothing pressed):
/// otherwise its key repeats reach the game once Alt joins the held keys (D moves the character).
fn release_held(keys: &[u16]) -> Result<(), String> {
    for &vk in keys {
        let vk = VIRTUAL_KEY(vk);
        if is_key_down(vk) {
            crate::hotkeys::released_by_copy(vk.0);
            send_inputs(&[key(vk, true)])?;
        }
    }
    Ok(())
}

/// Presses Ctrl+C once. A held Ctrl is reused and left down. `release_modifiers` lets go of Alt and
/// Shift still held from the user's shortcut (Alt + V) first: the game now puts the advanced text
/// in its plain copy and answers Ctrl+C on items where it ignores Ctrl+Alt+C (a Vaal unique such
/// as Zerphi's Genesis).
fn send_copy(release_modifiers: bool) -> Result<(), String> {
    let mut inputs = Vec::new();
    if release_modifiers {
        for (generic, sides) in [(VK_SHIFT, [VK_LSHIFT, VK_RSHIFT]), (VK_MENU, [VK_LMENU, VK_RMENU])] {
            for vk in held_modifier(generic, sides) {
                crate::hotkeys::released_by_copy(generic.0);
                inputs.push(key(vk, true));
            }
        }
    }
    let ctrl_sides = held_modifier(VK_CONTROL, [VK_LCONTROL, VK_RCONTROL]);
    let ctrl_held = !ctrl_sides.is_empty();
    if !ctrl_held {
        inputs.push(key(VK_CONTROL, false));
    }
    inputs.push(key(VK_C, false));
    inputs.push(key(VK_C, true));
    if !ctrl_held {
        inputs.push(key(VK_CONTROL, true));
    }

    for (i, input) in inputs.iter().enumerate() {
        if i > 0 {
            sleep(KEY_GAP);
        }
        send_inputs(std::slice::from_ref(input))?;
    }
    crate::debug::line(format!(
        "[copy] Ctrl+C injected ({} key events, modifiers released: {release_modifiers}).",
        inputs.len()
    ));
    Ok(())
}

/// The keys of one modifier that are down now: its left and right keys when Windows reports
/// them, else the generic key (some drivers only report VK_SHIFT, VK_CONTROL or VK_MENU).
fn held_modifier(generic: VIRTUAL_KEY, sides: [VIRTUAL_KEY; 2]) -> Vec<VIRTUAL_KEY> {
    let held: Vec<_> = sides.into_iter().filter(|&vk| is_key_down(vk)).collect();
    if held.is_empty() && is_key_down(generic) { vec![generic] } else { held }
}

/// Sends the events in one call and reports what Windows refused (SendInput returns how many
/// it inserted; fewer than asked is a blocked or rejected injection, never a silent success).
fn send_inputs(inputs: &[INPUT]) -> Result<(), String> {
    if inputs.is_empty() {
        return Ok(());
    }
    // SAFETY: every event in `inputs` is fully initialised, and the size is INPUT's.
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        return Ok(());
    }
    // SAFETY: plain Windows call, read right after the failed SendInput.
    let code = unsafe { GetLastError() }.0;
    let detail = format!("SendInput inserted {sent} of {} events, Windows error {code}", inputs.len());
    crate::debug::line(format!("[copy] {detail}"));
    Err(format!(
        "Windows blocked the keys sent to the game ({detail}). If Path of Exile 2 runs as administrator, run LazyPoe2 as administrator too."
    ))
}

pub(crate) fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
    // SAFETY: plain Windows call; an unmapped key just gets scan code 0.
    let scan = unsafe { MapVirtualKeyW(vk.0 as u32, MAPVK_VK_TO_VSC) } as u16;
    let mut flags = if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) };
    if vk.0 == VK_RCONTROL.0 || vk.0 == VK_RMENU.0 {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::looks_like_item_text;

    #[test]
    fn recognises_item_copies_in_supported_languages() {
        assert!(looks_like_item_text("Item Class: Gloves\nRarity: Rare"));
        assert!(looks_like_item_text("Classe d'objet: Gants\nRareté: Rare"));
        assert!(looks_like_item_text(include_str!("../../src/item/fixtures/rare-dagger-es.txt")));
        assert!(looks_like_item_text("Classe d’objet : Dagues"));
        assert!(looks_like_item_text("物品種類: 手套\n稀有度: 稀有"));
        assert!(looks_like_item_text("物品類別: 手套\n稀有度: 稀有"));
        assert!(looks_like_item_text("物品種類：手套\n稀有度：稀有"));
        assert!(looks_like_item_text("\u{feff}\u{200b}\n  物品種類 : 手套\n稀有度: 稀有"));
        assert!(looks_like_item_text("物品种类：手套\n稀有度：稀有"));
        assert!(looks_like_item_text("物品类别：手套\n稀有度：稀有"));
    }

    #[test]
    fn rejects_text_without_an_item_header() {
        assert!(!looks_like_item_text(""));
        assert!(!looks_like_item_text("hello world"));
        assert!(!looks_like_item_text("Classe de texte: Exemple"));
        assert!(!looks_like_item_text("Clase de objeto inventado"));
        assert!(!looks_like_item_text("物品種類手套\n稀有度: 稀有"));
        assert!(!looks_like_item_text(&"長".repeat(475)));
    }
}
