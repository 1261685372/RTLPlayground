"use strict";

var DOT1X_LABELS_EN = {
    x_title: "802.1X port authentication",
    x_enabled: "Enabled",
    x_guest: "Guest VLAN",
    x_mode: "Mode",
    x_action: "Unauthorized traffic",
    x_status: "Status",
    x_open: "open",
    x_auth: "authorized",
    x_unauth: "unauthorized",
    x_server: "RADIUS server",
    x_secret_p: "shared secret",
    x_secret_set: "secret set",
    x_secret_none: "no secret",
    x_secret_err: "Use 1–32 printable ASCII characters without spaces for the shared secret",
    x_supplicant: "Supplicant",
    x_mab: "MAC bypass",
    x_counts: "OK / fail",
    x_by_mac: "by address",
    x_off: "off",
    x_auto: "auto",
    x_fauth: "force authorized",
    x_funauth: "force unauthorized",
    x_drop: "drop",
    x_gvlan: "guest VLAN",
    x_note: "auto waits for a supplicant on the port, force-auth and force-unauth set the state by hand. Unauthorized traffic is dropped or moved to the guest VLAN (0 = none).",
};

var DOT1X_LABELS_ZH = {
    x_title: "802.1X 端口认证",
    x_enabled: "启用",
    x_guest: "访客 VLAN",
    x_mode: "认证模式",
    x_action: "未授权流量",
    x_status: "状态",
    x_open: "开放",
    x_auth: "已授权",
    x_unauth: "未授权",
    x_server: "RADIUS 服务器",
    x_secret_p: "共享密钥",
    x_secret_set: "已设置密钥",
    x_secret_none: "未设置密钥",
    x_secret_err: "共享密钥须为 1–32 个不含空格的可打印 ASCII 字符",
    x_supplicant: "客户端",
    x_mab: "MAC 认证旁路",
    x_counts: "成功 / 失败",
    x_by_mac: "MAC 认证",
    x_off: "关闭",
    x_auto: "自动",
    x_fauth: "强制授权",
    x_funauth: "强制未授权",
    x_drop: "丢弃",
    x_gvlan: "访客 VLAN",
    x_note: "自动模式等待端口客户端认证。未授权流量可丢弃或送往访客 VLAN，0 表示无访客 VLAN。"
};

function initDot1x() {
    Object.assign(LANG.en, DOT1X_LABELS_EN);
    Object.assign(LANG.zh, DOT1X_LABELS_ZH);
    i18nApply($("tab-dot1x"));

    var X_MODES = [
        ["off", "x_off"],
        ["auto", "x_auto"],
        ["force-auth", "x_fauth"],
        ["force-unauth", "x_funauth"]
    ];
    var X_ACTS = [
        ["drop", "x_drop"],
        ["guest", "x_gvlan"]
    ];

    function xSel(opts, cur, fn) {
        var s = h("select", {
            class: "in",
            onchange: function() {
                fn(this.value)
            }
        });
        opts.forEach(function(o) {
            s.appendChild(h("option", {
                value: o[0],
                text: t(o[1])
            }))
        });
        s.value = cur;
        return s;
    }

    function dot1xLoad() {
        if (curTab !== "dot1x") return;
        return getJSON("/dot1x.json").then(function(s) {
            $("x_en").checked = !!s.on;
            if (document.activeElement !== $("x_guest")) $("x_guest").value = s.guest;
            var tb = $("x_table").tBodies[0];
            tb.innerHTML = "";
            byPort(s.ports).forEach(function(p) {
                var tr = tb.insertRow();
                tr.insertCell().textContent = p.portNum;
                tr.insertCell().appendChild(xSel(X_MODES, p.mode, function(v) {
                    postCmd("port " + p.portNum + " dot1x " + v).then(function() {
                        setTimeout(dot1xLoad, 300)
                    }).catch(function() {});
                }));
                tr.insertCell().appendChild(xSel(X_ACTS, p.action, function(v) {
                    postCmd("port " + p.portNum + " dot1x action " + v).then(function() {
                        setTimeout(dot1xLoad, 300)
                    }).catch(function() {});
                }));
                var mc = tr.insertCell();
                if (p.mode === "auto") {
                    var mb = h("label", {
                        class: "switch"
                    }, [h("input", {
                        type: "checkbox",
                        onchange: function() {
                            postCmd("port " + p.portNum + " dot1x mab " + (this.checked ? "on" : "off")).then(function() {
                                setTimeout(dot1xLoad, 300)
                            }).catch(function() {});
                        }
                    }), h("i")]);
                    mb.firstChild.checked = !!p.mab;
                    mc.appendChild(mb);
                } else mc.textContent = "-";
                var st = tr.insertCell();
                if (!s.on || p.mode === "off") st.innerHTML = badge(t("x_open"));
                else st.innerHTML = p.authorized ? badge(t("x_auth"), "ok") : badge(t("x_unauth"), "bad");
                tr.insertCell().textContent = p.state ? (p.identity ? p.identity + (p.viaMab ? " " + t("x_by_mac") : "") + " (" + p.state + ")" : p.state) : "-";
                tr.insertCell().textContent = p.state ? p.ok + " / " + p.fail : "-";
            });
            if (document.activeElement !== $("x_server") && document.activeElement !== $("x_sport")) {
                $("x_server").value = s.server === "0.0.0.0" ? "" : s.server;
                $("x_sport").value = s.serverPort || 1812;
            }
            $("x_secret").placeholder = t(s.secretSet ? "x_secret_set" : "x_secret_none");
        });
    }
    $("x_server_apply").addEventListener("click", function() {
        var ip = $("x_server").value.trim(),
            port = $("x_sport").value || 1812,
            sec = $("x_secret").value;
        var cmds = [];
        if (sec && !/^[!-~]{1,32}$/.test(sec)) {
            toast(t("x_secret_err"), "err");
            return;
        }
        if (ip) cmds.push("dot1x server " + ip + " " + port);
        if (sec) cmds.push("dot1x secret " + sec);
        if (!cmds.length) return;
        postCmds(cmds).then(function() {
            $("x_secret").value = "";
            setTimeout(dot1xLoad, 300)
        }).catch(function() {});
    });
    $("x_en").addEventListener("change", function() {
        var el = this;
        postCmd("dot1x " + (el.checked ? "on" : "off")).then(function() {
            setTimeout(dot1xLoad, 300)
        }).catch(function() {
            el.checked = !el.checked
        });
    });
    $("x_guest_apply").addEventListener("click", function() {
        postCmd("dot1x guest " + ($("x_guest").value || 0)).then(function() {
            setTimeout(dot1xLoad, 300)
        }).catch(function() {});
    });
    var dot1xPoller = new Poller(dot1xLoad, 3000);
    return {
        enter: function() {
            dot1xPoller.start()
        },
        leave: function() {
            dot1xPoller.stop()
        }
    };
}
