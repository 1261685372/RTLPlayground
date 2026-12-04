const panel = $("led-panel");
const ports = $("led-ports");
const note = $("led-note");

if (rtlLang === "zh") {
    $("led-panel-label").textContent = "所有面板灯";
    $("led-ports-label").textContent = "所有网口灯";
}
note.textContent = rtlLang === "zh"
    ? "关闭面板灯会同时熄灭网口灯。保存到 Flash 可在重启后保留设置。"
    : "Turning off the panel also turns off port LEDs. Save to flash to retain settings after reboot.";

function render(response) {
    const status = /^panel (on|off)\s+ports (on|off)\b/m.exec(response.body);
    if (!status) throw new Error("LED status unavailable");
    panel.checked = status[1] === "on";
    ports.checked = panel.checked && status[2] === "on";
    panel.disabled = false;
    ports.disabled = !panel.checked;
}

async function update(command) {
    panel.disabled = ports.disabled = true;
    try {
        if (command) await postCmd(command, true);
        render(await postCmd("led", true));
    } catch (error) {
        if (command) {
            try {
                render(await postCmd("led", true));
            } catch {}
        }
        toast(t("t_failed", {c: t("nav_led")}), "err");
    }
}

panel.addEventListener("change", () => update("led panel " + (panel.checked ? "on" : "off")));
ports.addEventListener("change", () => update("led ports " + (ports.checked ? "on" : "off")));

export function refresh() {
    return update();
}
