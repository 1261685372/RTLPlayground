const fieldLabels = {
    en: {
        presence: "Module presence", inserted: "Inserted", empty: "Empty slot",
        type: "Transceiver type", connector: "Connector", compliance: "Ethernet compliance",
        medium: "Medium", wavelength: "Wavelength", rate: "Nominal bit rate",
        oui: "Vendor OUI", vendor: "Vendor", model: "Part number", revision: "Revision",
        serial: "Serial number", date: "Date code", noSlots: "This switch has no SFP ports.",
        reading: "Reading SFP modules…", unreadable: "Module information could not be read.",
        passive: "Passive copper cable", active: "Active copper cable", optical: "Optical fiber"
    },
    zh: {
        presence: "模块状态", inserted: "已插入", empty: "未插入",
        type: "收发器类型", connector: "连接器", compliance: "以太网合规代码",
        medium: "传输介质", wavelength: "波长", rate: "标称比特率",
        oui: "供应商 OUI", vendor: "供应商名称", model: "模块型号", revision: "模块修订",
        serial: "序列号", date: "日期代码", noSlots: "此设备没有 SFP 端口。",
        reading: "正在读取 SFP 模块…", unreadable: "无法读取模块信息。",
        passive: "无源铜缆", active: "有源铜缆", optical: "光纤"
    }
};

const connectorTypes = {
    1: "SC", 7: "LC", 8: "MT-RJ", 9: "MU", 11: "Optical pigtail",
    12: "MPO 1×12", 33: "Copper pigtail", 34: "RJ45", 35: "Fixed connector"
};
const ethernetCodes = [
    [3, 0x80, "10GBASE-ER"], [3, 0x40, "10GBASE-LRM"],
    [3, 0x20, "10GBASE-LR"], [3, 0x10, "10GBASE-SR"],
    [6, 0x08, "1000BASE-T"], [6, 0x04, "1000BASE-CX"],
    [6, 0x02, "1000BASE-LX"], [6, 0x01, "1000BASE-SX"]
];

function moduleFields(hex, label) {
    if (!/^[0-9a-f]{192}$/i.test(hex)) return [];
    const data = hex.match(/../g).map(byte => parseInt(byte, 16));
    if (data[0] !== 3) return [];
    const ascii = (offset, length) => data.slice(offset, offset + length)
        .map(byte => byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : " ").join("").trim();
    const compliance = ethernetCodes
        .filter(([offset, bit]) => data[offset] & bit).map(([, , standard]) => standard);
    if ((data[3] & 1) && data[36]) compliance.push("0x" + hex.slice(72, 74).toUpperCase());
    const connector = data[2] && (connectorTypes[data[2]] || "0x" + hex.slice(4, 6).toUpperCase());
    const copper = data[8] & 0x0c;
    const wavelength = data[60] * 256 + data[61];
    const rate = data[12] === 255 ? data[66] * 250 : data[12] * 100;
    const oui = data.slice(37, 40).some(Boolean) && hex.slice(74, 80).match(/../g).join(":").toUpperCase();
    const medium = copper & 4 ? label.passive : copper & 8 ? label.active :
        wavelength && wavelength !== 65535 && ![33, 34, 35].includes(data[2]) ? label.optical : "";
    return [
        [label.type, "SFP/SFP+/SFP28"], [label.connector, connector],
        [label.compliance, compliance.join(", ")], [label.medium, medium],
        [label.wavelength, medium === label.optical && wavelength + " nm"],
        [label.rate, rate && rate + " Mbps"], [label.oui, oui],
        [label.vendor, ascii(20, 16)], [label.model, ascii(40, 16)],
        [label.revision, ascii(56, 4)], [label.serial, ascii(68, 16)], [label.date, ascii(84, 8)]
    ].map(([name, value]) => [name, value || "–"]);
}

function moduleCard(port, identity, label) {
    const present = Object.prototype.hasOwnProperty.call(identity, port.port);
    const rows = [
        [label.presence, present ? label.inserted : label.empty],
        [t("p_state"), port.link && port.link !== "DOWN" ? port.link : t("c_down")]
    ];
    const fields = present ? moduleFields(identity[port.port], label) : [];
    if (fields.length) {
        rows.push(...fields);
    } else if (present) {
        rows.push(
            [label.vendor, port.sfp_vendor || "–"],
            [label.model, port.sfp_model || "–"],
            [label.serial, port.sfp_serial || "–"]
        );
    }
    if (present && port.enabled) rows.push(...sfpDiagnosticRows(port));
    const children = [
        h("h2", {text: t("c_port") + " " + port.port + " (SFP)"}),
        h("dl", {class: "sfp-fields"}, rows.map(([name, value]) => h("div", null, [
            h("dt", {text: name}), h("dd", {text: value})
        ])))
    ];
    if (present && !fields.length) children.push(h("p", {class: "small mut", text: label.unreadable}));
    return h("article", {class: "card"}, children);
}

export async function refresh() {
    const label = fieldLabels[rtlLang] || fieldLabels.en;
    const status = $("sfp-status");
    status.textContent = label.reading;
    const [identity] = await Promise.all([getJSON("/sfp.json"), pollStatus()]);
    if (curTab !== "sfp") return;
    const ports = S.ports.filter(port => port.isSFP);
    $("sfp-cards").replaceChildren(...ports.map(port => moduleCard(port, identity, label)));
    status.textContent = ports.length ? "" : label.noSlots;
}
