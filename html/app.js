"use strict";
Object.assign(LANG.en, ACL_LABELS.en);
Object.assign(LANG.zh, ACL_LABELS.zh);
var rtlLang = (function() {
    var s = null;
    try {
        s = localStorage.getItem("rtl_lang");
    } catch (e) {}
    if (s && LANG[s]) return s;
    var b = (navigator.language || "en").slice(0, 2);
    return LANG[b] ? b : "en";
})();

function t(k, v) {
    var s = LANG[rtlLang][k] || LANG.en[k] || k;
    if (v)
        for (var x in v) s = s.split("{" + x + "}").join(v[x]);
    return s;
}

function i18nApply() {
    document.querySelectorAll("[data-i18n]").forEach(function(el) {
        el.textContent = t(el.getAttribute("data-i18n"))
    });
    document.querySelectorAll("[data-i18n-t]").forEach(function(el) {
        el.title = t(el.getAttribute("data-i18n-t"))
    });
    document.querySelectorAll("[data-i18n-p]").forEach(function(el) {
        el.placeholder = t(el.getAttribute("data-i18n-p"))
    });
}

var S = {
    ports: [],
    n: 0,
    sfpSlot: [],
    info: {},
    detail: null,
    tip: null,
    dirty: false,
    prev: null,
    prevT: 0,
    rates: [],
    mtu: [],
};
var $ = function(id) {
    return document.getElementById(id)
};

function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs)
        for (var k in attrs) {
            if (k === "text") e.textContent = attrs[k];
            else if (k === "html") e.innerHTML = attrs[k];
            else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
            else e.setAttribute(k, attrs[k]);
        }
    if (kids) kids.forEach(function(c) {
        e.appendChild(c)
    });
    return e;
}

function esc(s) {
    return String(s).replace(/[&<>"]/g, function(c) {
        return {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;"
        } [c]
    })
}

function badge(txt, cls, tip) {
    return '<span class="badge' + (cls ? " " + cls : "") + '"' + (tip ? ' title="' + esc(tip) + '"' : "") + ">" + esc(txt) + (tip ? " 🛈" : "") + "</span>"
}

function linkBadge(p) {
    if (!p.enabled) return badge(t("c_off"));
    if (!p.link) return "-";
    return p.link !== "DOWN" ? badge(p.link, "ok") : badge(t("c_down"));
}

function applyTheme() {
    var pref;
    try {
        pref = localStorage.getItem("theme") || "auto";
    } catch (e) {
        pref = "auto";
    }
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var th = pref;
    if (pref === "auto") th = dark ? "dark" : "light";
    if (pref === "auto-sel") th = dark ? "sel-dark" : "sel-light";
    document.documentElement.dataset.theme = th;
    $("themeSel").value = pref;
}
$("themeSel").addEventListener("change", function() {
    try {
        localStorage.setItem("theme", this.value);
    } catch (e) {}
    applyTheme();
});
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
applyTheme();
$("langSel").value = rtlLang;
$("langSel").addEventListener("change", function() {
    try {
        localStorage.setItem("rtl_lang", this.value);
    } catch (e) {}
    location.reload();
});
i18nApply();

/* The firmware shares one output buffer across connections and delimits
 * responses by closing, so the next request must wait for the previous
 * BODY, not just its headers. */
var _q = Promise.resolve();

function api(path, opts) {
    return new Promise(function(resolve, reject) {
        _q = _q.then(function() {
            opts = opts || {};
            var ctl = ("AbortController" in window) ? new AbortController() : null;
            if (ctl) opts.signal = ctl.signal;
            var to = setTimeout(function() {
                if (ctl) ctl.abort()
            }, 10000);
            return fetch(path, opts).then(function(r) {
                if (r.status === 401) {
                    clearTimeout(to);
                    location.href = "/login.html";
                    throw new Error("auth");
                }
                return r.text().then(function(body) {
                    clearTimeout(to);
                    resolve({
                        ok: r.ok,
                        status: r.status,
                        body: body
                    });
                });
            }).catch(function(e) {
                clearTimeout(to);
                reject(e)
            });
        });
    });
}

function getJSON(p) {
    return api(p).then(function(r) {
        if (!r.ok) throw new Error(p + " " + r.status);
        return JSON.parse(r.body)
    })
}

function getText(p) {
    return api(p).then(function(r) {
        if (!r.ok) throw new Error(p + " " + r.status);
        return r.body
    })
}

var CONF_CMDS = [
    /^led (panel|ports) (on|off)$/,
    /^mac\s+[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}$/i,
    /^ip\s+(\d{1,3}\.){3}\d{1,3}$/,
    /^ip\s+dhcp$/,
    /^ip2\s+(off|(\d{1,3}\.){3}\d{1,3}\s+(\d{1,3}\.){3}\d{1,3})$/,
    /^gw\s+(\d{1,3}\.){3}\d{1,3}$/,
    /^netmask\s+(\d{1,3}\.){3}\d{1,3}$/,
    /^syslog\s+(on|off)$/,
    /^syslog\s+ip\s+(\d{1,3}\.){3}\d{1,3}$/,
    /^syslog\s+port\s+\d{1,5}$/,
    /^session\s+\d{1,5}$/,
    /^dns\s+server\s+(\d{1,3}\.){3}\d{1,3}(\s+(\d{1,3}\.){3}\d{1,3})?$/,
    /^ntp\s+(on|off)$/,
    /^ntp\s+server\s+[A-Za-z0-9.-]{1,47}$/,
    /^ntp\s+interval\s+\d{1,4}$/,
    /^ntp\s+timezone\s+[+-]?\d{1,2}(:\d{2})?$/,
    /^ntp\s+dst\s+(off|eu|us)$/,
    /^passwd\s+\S+$/, /^hostname\s+\S{1,23}$/,
    /^vlan\s+\d+\s+(d|mgmt)$/m,
    /^vlan\s+\d+(\s+[a-zA-Z]\w*)?(\s+\d+t?)*$/m,
    /^pvid\s+\d+\s+\d+$/m,
    /^ingress(\s+\d+[tua])+$/, /^ingress\s+[tua]$/,
    /^port\s+\d+\s+(10m|100m|1g|2g5|5g|10g|auto|on|off)(\s+(half|full))?$/,
    /^port\s+\d+\s+name(\s+\S+)?$/,
    /^port\s+\d+\s+lldp\s+(permit|block)+$/,
    /^eee\s+(on|off)(\s+\d+)?(\s+(100m|1g|2g5))?$/,
    /^mirror(\s+\d+)(\s+\d+[tr]?)+$/, /^mirror\s+off$/,
    /^lag\s+[1-4](\s+\d+)+$/, /^lag\s+[1-4]\s+d$/,
    /^lag\s+[1-4]\s+lacp(\s+\d+)+$/,
    /^lag\s+[1-4]\s+lacp\s+off$/,
    /^laghash\s+[1-4](\s+\w+)+$/,
    /^isolate\s+\d+(\s+(off|\d+))+$/,
    /^stp\s+(on|off)$/, /^stp\s+(prio|hello|maxage|fwd|txhold)\s+\d+$/,
    /^stp\s+version\s+(rstp|stp)$/,
    /^stp\s+pathcost\s+(long|short)$/,
    /^stp\s+bpdu\s+(filter|flood)$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+(on|off)$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+edge\s+(on|off|auto)$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+cost\s+\d+$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+prio\s+\d+$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+guard\s+(none|bpdu|root)$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+filter\s+(on|off)$/,
    /^stp\s+(port\s+\d+|lag\s+[1-4])\s+p2p\s+(auto|on|off)$/,
    /^(igmp|mld)\s+(on|off)$/,
    /^mtu\s+\d+\s+\d+$/,
    /^l2\s+aging\s+\d+$/,
    /^l2\s+static\s+\d{1,2}\s+(?:delete|\d{1,4}\s+[a-fA-F0-9:-]{17}\s+\d{1,2}(?:\s+(?:name=[a-fA-F0-9]{2,80}|[\d.]+))?)$/,
    /^wol\s+schedule\s+[1-8]\s+(?:delete|(?:off|\d{1,4})\s+[a-f0-9:-]{17}\s+(?:auto|\d{1,4})\s+[a-f0-9]{2,62})$/i,
    /^lldp\s+(on|off)$/,
    /^bw\s+(in|out)\s+\d+\s+\S+$/,
    /^storm\s+\d+\s+(bcast|mcast|ucast|umcast)\s+(off|\d+\s+(pps|kbps))$/,
    /^acl\s+\d{1,2}\s+\S.*$/,
    /^acl\s+meter\s+\d{1,2}\s+\d+\s+(kbps|pps)\s+\d+(\s+ifg)?$/,
    /^acl\s+field\s+\d{1,2}\s+(off(\s+\d{1,3})?|(raw|llc|ipv4|arp|ipv6|ip|l4)\s+\d{1,3})$/,
    /^acl\s+default\s+(permit|drop(\s+\d)+)$/,
    /^acl\s+counter\s+\d{1,2}\s+(mode\s+(bytes|packets)|width\s+(32|64))$/,
    /^acl\s+gpio\s+([0-3]\s+(on|off)|polarity\s+(high|low))$/,
    /^dhcp\s+snooping\s+(on|off)$/,
    /^dhcp\s+snooping\s+trust(\s+\d)+$/,
    /^dhcp\s+snooping\s+trust\s+none$/,
    /^dhcpd\s+(on|off|pool\s+\d{1,3}\s+\d{1,3}|settings\s+[0-9a-f]+)$/i,
];

function isConfCmd(line) {
    for (var i = 0; i < CONF_CMDS.length; i++)
        if (CONF_CMDS[i].test(line)) return true;
    return false;
}

function setDirty(d) {
    S.dirty = d;
    $("dirty").classList.toggle("show", d);
    $("saveBtn").classList.toggle("pri", d);
}

function postCmd(cmd, quiet) {
    return api("/cmd", {
        method: "POST",
        body: cmd
    }).then(function(r) {
        if (!r.ok) throw new Error(((r.body || "").split("\n")[0]) || t("t_rejected", {
            c: cmd
        }));
        if (isConfCmd(cmd.trim())) setDirty(true);
        if (!quiet) toast(t("t_applied", {
            c: cmd
        }), "ok");
        return r;
    }, function(e) {
        toast(e.message || t("t_failed", {
            c: cmd
        }), "err");
        throw e;
    });
}

function postCmds(list) {
    var p = Promise.resolve();
    list.forEach(function(c) {
        p = p.then(function() {
            return postCmd(c, true)
        })
    });
    return p.then(function() {
        toast(t("t_cmds", {
            n: list.length
        }), "ok")
    });
}

function toast(msg, cls) {
    var el = h("div", {
        class: "toast " + (cls || ""),
        text: msg
    });
    $("toasts").appendChild(el);
    setTimeout(function() {
        el.style.opacity = "0";
        el.style.transition = "opacity .3s";
    }, 3400);
    setTimeout(function() {
        el.remove()
    }, 3800);
}

function modal(title, bodyEl, buttons) {
    S.detail = null;
    portTip(); // Hide if open
    $("mtitle").textContent = title;
    var b = $("mbody");
    b.innerHTML = "";
    b.appendChild(bodyEl);
    var f = $("mfoot");
    f.innerHTML = "";
    (buttons || []).forEach(function(bt) {
        f.appendChild(bt)
    });
    $("mback").classList.add("show");
}

function closeModal() {
    S.detail = null;
    if (ctrPoll) ctrPoll.stop();
    $("mback").classList.remove("show")
}
$("mx").addEventListener("click", closeModal);
$("mback").addEventListener("click", function(e) {
    if (e.target === this) closeModal()
});

function confirmModal(title, detail, onok) {
    var b = h("div");
    if (detail) b.appendChild(h("p", {
        class: "small",
        text: detail
    }));
    modal(title, b, [
        h("button", {
            class: "ctl",
            text: t("c_cancel"),
            onclick: closeModal
        }),
        h("button", {
            class: "ctl pri",
            text: t("c_confirm"),
            onclick: function() {
                closeModal();
                onok()
            }
        }),
    ]);
}

var NAV_GROUPS = {
    multicast: {
        icon: "M12 3v7m0 0L5 16m7-6 7 6M3 16h4v4H3zM17 16h4v4h-4z",
        labelKey: "nav_multicast"
    },
    dhcp: {
        icon: "M4 4h16v7H4zM4 13h16v7H4zM7 7h2m-2 9h2",
        labelKey: "nav_dhcp_services"
    },
    tools: {
        icon: "M14 3l7 7-3 3-7-7zM3 18l6-6 3 3-6 6H3z",
        labelKey: "nav_tools"
    }
};

var TABS = [{
        id: "dash",
        icon: "M3 13h4v8H3zM10 8h4v13h-4zM17 3h4v18h-4z"
    },
    {
        id: "ports",
        icon: "M2 7h20v10H2zM6 11v2M10 11v2M14 11v2M18 11v2"
    },
    {
        id: "stp",
        icon: "M12 3v5M12 8L5 13v8M12 8l7 5v8M2 21h20"
    },
    {
        id: "stats",
        icon: "M4 20V10M10 20V4M16 20v-7M22 20H2"
    },
    {
        id: "vlan",
        icon: "M12 3v6M12 9l-7 5M12 9l7 5M5 14v5M19 14v5M3 21h4M17 21h4"
    },
    {
        id: "l2",
        icon: "M4 5h16M4 12h16M4 19h10"
    },
    {
        id: "acl",
        icon: "M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6"
    },
    {
        id: "mirror",
        icon: "M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4"
    },
    {
        id: "isolate",
        icon: "M4 4h6v6H4zM14 14h6v6h-6zM14 4h6v6h-6zM4 14h6v6H4z"
    },
    {
        id: "lag",
        icon: "M7 8a4 4 0 100 8h3M17 8a4 4 0 110 8h-3M9 12h6"
    },
    {
        id: "lldp",
        icon: "M11 12a1 1 0 002 0 1 1 0 00-2 0M8.5 8.5a5 5 0 000 7M15.5 8.5a5 5 0 010 7M5.6 5.6a9 9 0 000 12.8M18.4 5.6a9 9 0 010 12.8"
    },
    {
        id: "eee",
        icon: "M13 2L4 14h6l-1 8 9-12h-6z"
    },
    {
        id: "bw",
        icon: "M4 18a8 8 0 0116 0M12 18l4-6"
    },
    {
        id: "igmp",
        icon: "M4 6h16M4 12h12M4 18h8",
        group: "multicast"
    },
    {
        id: "mld",
        icon: "M4 6h16M4 12h12M4 18h8",
        group: "multicast"
    },
    {
        id: "dhcp-server",
        icon: "M4 5h16v14H4zM8 10h8m-8 4h8",
        group: "dhcp"
    },
    {
        id: "dhcp-snooping",
        icon: "M12 3l7 3v5c0 4-3 7-7 10-4-3-7-6-7-10V6zM9 12l2 2 4-4",
        group: "dhcp"
    },
    {
        id: "wol",
        icon: "M12 2v10M5.6 5.6a9 9 0 1012.8 0",
        group: "tools"
    },
    {
        id: "ping",
        icon: "M3 12h4l3-7 4 14 3-7h4",
        group: "tools"
    },
    {
        id: "cabletest",
        icon: "M4 4h8v6H4zM6 10v4a6 6 0 0012 0v-4m-3-3h6v3h-6z",
        group: "tools"
    },
    {
        id: "sfp",
        icon: "M4 6h16v12H4zM8 6v4h8V6m-8 8h2m4 0h2",
        group: "tools"
    },
    {
        id: "led",
        icon: "M9 18h6m-5 3h4M8 14a6 6 0 118 0l-1 1v1H9v-1z",
        group: "tools"
    },
    {
        id: "system",
        icon: "M12 8a4 4 0 100 8 4 4 0 000-8zM4 12h2M18 12h2M12 4v2M12 18v2M6 6l1.5 1.5M16.5 16.5L18 18M18 6l-1.5 1.5M7.5 16.5L6 18"
    },
    {
        id: "fw",
        icon: "M12 3v12M8 11l4 4 4-4M4 19h16"
    },
];
var curTab = "dash";
var tabHooks = {};

var navGroups = {};

function navGroup(id) {
    var group = NAV_GROUPS[id];
    if (!navGroups[id]) {
        var el = h("li", {
            id: "nv-" + id,
            class: "navgroup"
        });
        var sub = h("ul", {
            class: "navsub"
        });
        el.appendChild(h("div", {
            class: "navhead",
            onclick: function() {
                el.classList.toggle("open")
            }
        }, [
            h("span", {
                html: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="2"><path d="' + group.icon + '"/></svg>'
            }),
            h("span", {
                text: t(group.labelKey)
            }),
            h("span", {
                class: "caret",
                text: "\u203a"
            }),
        ]));
        el.appendChild(sub);
        $("navlist").appendChild(el);
        navGroups[id] = el;
    }
    return navGroups[id].querySelector("ul.navsub");
}

function showTab(id) {
    var old = tabHooks[curTab];
    if (old && old.leave) old.leave();
    curTab = id;
    TABS.forEach(function(tb) {
        $("tab-" + tb.id).classList.toggle("act", tb.id === id);
        $("nv-" + tb.id).classList.toggle("act", tb.id === id);
    });
    $("ttitle").textContent = t("nav_" + id);
    var tb = null;
    TABS.forEach(function(t) {
        if (t.id === id) tb = t;
    });
    if (tb && tb.group) {
        var g = $("nv-" + tb.group);
        if (g) g.classList.add("open");
    }
    $("nav").classList.remove("open");
    if (location.hash !== "#" + id) history.replaceState(null, "", "#" + id);
    var hk = tabHooks[id];
    if (hk && hk.enter) hk.enter();
}
TABS.forEach(function(tb) {
    var li = h("li", {
        id: "nv-" + tb.id,
        onclick: function() {
            showTab(tb.id)
        }
    }, [
        h("span", {
            html: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="2"><path d="' + tb.icon + '"/></svg>'
        }),
        h("span", {
            text: t("nav_" + tb.id)
        }),
    ]);
    if (tb.group) {
        navGroup(tb.group).appendChild(li);
        return;
    }
    $("navlist").appendChild(li);
});
$("burger").addEventListener("click", function() {
    $("nav").classList.toggle("open")
});

$("nav-overlay").addEventListener("click", function() {
    $("nav").classList.remove("open");
    $("burger").focus();
});

var IDLE_STOP_MS = 600000,
    lastInput = Date.now();
["mousemove", "mousedown", "keydown", "touchstart", "wheel"].forEach(function(ev) {
    addEventListener(ev, function() {
        lastInput = Date.now()
    }, {
        passive: true
    });
});

function Poller(fn, ms) {
    this.fn = fn;
    this.ms = ms;
    this.on = false;
    this.t = null
}
Poller.prototype.start = function() {
    if (this.on) return;
    this.on = true;
    this.gen = (this.gen || 0) + 1;
    this.tick(this.gen)
};
Poller.prototype.stop = function() {
    this.on = false;
    clearTimeout(this.t)
};
Poller.prototype.tick = function(gen) {
    var self = this;
    if (!self.on || gen !== self.gen) return;
    var quiet = document.hidden || Date.now() - lastInput > IDLE_STOP_MS;
    var run = quiet ? Promise.resolve() : Promise.resolve().then(self.fn).catch(function() {});
    run.then(function() {
        if (self.on && gen === self.gen) {
            self.t = setTimeout(function() { self.tick(gen); }, self.ms);
        }
    });
};

function byPort(a) {
    return a.sort(function(x, y) {
        return x.port - y.port
    })
}

var statusRequest;
function pollStatus() {
    if (statusRequest) return statusRequest;
    statusRequest = Promise.all([
        getJSON("/ports.json"),
        getJSON("/traffic.json")
    ]).then(function([s,t]) {
        byPort(s);
        var traffic = new Map(t.map(function(p) { return [p.port, p]; }));
        s = s.map(function(p) { return { ...p, ...traffic.get(p.port) }; });
        S.ports = s;
        var now = Date.now();
        if (!S.n) {
            S.n = s.length;
            var slot = 0;
            s.forEach(function(p) {
                if (p.isSFP) {
                    slot++;
                    S.sfpSlot[p.port - 1] = slot;
                }
            });
            buildStrip();
        }
        var dt = (now - S.prevT) / 1000;
        if (S.prev && dt > 0.2) {
            var previous = new Map(S.prev.map(function(p) { return [p.port, p]; }));
            S.rates = [];
            s.forEach(function(p) {
                var q = previous.get(p.port);
                if (q) S.rates[p.port - 1] = {
                    tx: counterRate(p.txG, q.txG, dt),
                    rx: counterRate(p.rxG, q.rxG, dt),
                    txMbps: counterRate(p.txOct, q.txOct, dt, 8 / 1e6),
                    rxMbps: counterRate(p.rxOct, q.rxOct, dt, 8 / 1e6)
                };
            });
        }
        if (dt > 0.2) {
            S.prev = s;
            S.prevT = now;
        }
        updateStrip();
        var hk = tabHooks[curTab];
        if (hk && hk.status) hk.status();
    }).finally(function() { statusRequest = null; });
    return statusRequest;
}
var STATUS_POLL_MS = 2500;
var statusPoller = new Poller(function() {
    if (curTab !== "dash") return pollStatus();
}, STATUS_POLL_MS);
statusPoller.start();

function needPorts(fn) {
    if (S.n) return fn();
    pollStatus().then(fn).catch(function() {});
}

function counterRate(current, previous, seconds, factor = 1) {
    if (current == null || previous == null) return null;
    var delta = BigInt(current) - BigInt(previous);
    return delta >= 0n ? Number(delta) * factor / seconds : null;
}

function counterText(v) {
    return v == null ? "-" : BigInt(v).toString();
}

function fmtPps(v) {
    if (v == null) return "-";
    if (v >= 1e6) return (v / 1e6).toFixed(1) + " M";
    if (v >= 1e3) return (v / 1e3).toFixed(1) + " k";
    return Math.round(v);
}

function portLabel(p) {
    return p.name ? p.port + " " + p.name : String(p.port)
}

function portTip(i) {
    S.tip = (typeof i === "number" && S.detail == null && S.ports[i]) ? i : null;
    var tip = $("ptip");
    tip.classList.toggle("show", S.tip != null);
    if (S.tip == null) return;
    tip.innerHTML = "";
    tip.appendChild(detailTable(S.ports[S.tip]));
    var r = $("pp" + S.tip).getBoundingClientRect();
    var left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + (r.width - tip.offsetWidth) / 2));
    tip.style.top = (r.bottom + 8) + "px";
    tip.style.left = left + "px";
    tip.style.setProperty("--ax", (r.left + r.width / 2 - left) + "px");
}
["scroll", "resize"].forEach(function(ev) {
    addEventListener(ev, portTip, {
        passive: true,
        capture: true
    })
});

function buildStrip() {
    var st = $("strip");
    st.innerHTML = "";
    for (var i = 0; i < S.n; i++)(function(i) {
        var p = S.ports[i] || {};
        st.appendChild(h("div", {
            class: "port" + (p.isSFP ? " sfp" : ""),
            id: "pp" + i,
            onclick: function() {
                portDetail(i)
            },
            onpointerenter: function(e) {
                // Don't momentarily flash the modal when tapping via touchscreen
                if (e.pointerType !== "touch") portTip(i)
            },
            onpointerleave: portTip
        }, [
            h("span", {
                class: "pn",
                text: String(i + 1)
            }),
            h("i", {
                class: "jack"
            }),
            h("span", {
                class: "ps",
                id: "ppl" + i,
                text: "..."
            }),
        ]));
    })(i);
}

function updateStrip() {
    S.ports.forEach(function(p) {
        var i = p.port - 1,
            el = $("pp" + i),
            lb = $("ppl" + i);
        if (!el) return;
        el.classList.toggle("dis", !p.enabled);
        var up = p.enabled && p.link && p.link !== "DOWN";
        el.classList.toggle("up", !!up);
        if (up) el.style.setProperty("--pc", "var(" + "--s" + p.link.replace(/\-[HF]D$/,"").replace("2.5G","2G5").toLowerCase() + ")");
        lb.textContent = !p.enabled ? t("c_off") : (p.link === "DOWN" ? t("c_down") : p.link || "-");
    });
    if (S.tip != null) portTip(S.tip);
    if (S.detail != null) {
        var b = $("mbody");
        b.innerHTML = "";
        b.appendChild(detailTable(S.ports[S.detail]));
    }
}

function pU16(v) {
    return parseInt(v, 16) & 0xffff
}

function pI16(v) {
    var x = parseInt(v, 16),
        n = x & 0x7fff;
    return (x & 0x8000) ? n - 0x8000 : n
}

function calSO(val, cal) {
    if (typeof cal !== "string") return val;
    if (cal.slice(0, 2) === "0x") cal = cal.slice(2);
    if (cal.length !== 8) return val;
    return (pU16(cal.slice(0, 4)) / 256) * val + pI16(cal.slice(4, 8));
}

function calRx(val, cal) {
    if (typeof cal !== "string") return val;
    if (cal.slice(0, 2) === "0x") cal = cal.slice(2);
    if (cal.length !== 40) return val;
    var b = cal.match(/.{2}/g).map(function(x) {
        return parseInt(x, 16)
    });
    var v = new DataView(new Uint8Array(b).buffer);
    return v.getFloat32(0) * Math.pow(val, 4) + v.getFloat32(4) * Math.pow(val, 3) +
        v.getFloat32(8) * Math.pow(val, 2) + v.getFloat32(12) * val + v.getFloat32(16);
}

function dBm(mw) {
    return 10 * Math.log10(Math.max(mw, 1e-4))
}

function hasSfpWord(value) {
    return /^0x[0-9a-f]{4}$/i.test(value);
}

function sfpDiagnosticRows(p) {
    var rows = [];
    var ext = p.sfp_options & 0x40;
    var hasState = ext && /^0x[0-9a-f]{2}$/i.test(p.sfp_state);
    if (ext) {
        var tx = calSO(pU16(p.sfp_txpower), p.sfp_txpower_cal) / 10000;
        var rx = calRx(pU16(p.sfp_rxpower), p.sfp_rxpower_cal) / 10000;
        if (hasSfpWord(p.sfp_temp)) rows.push([t("p_temp"), (calSO(pI16(p.sfp_temp), p.sfp_temp_cal) / 256).toFixed(1) + " \u00b0C"]);
        if (hasSfpWord(p.sfp_vcc)) rows.push([t("p_vcc"), (calSO(pU16(p.sfp_vcc), p.sfp_vcc_cal) / 10000).toFixed(2) + " V"]);
        if (hasSfpWord(p.sfp_txbias)) rows.push([t("p_txbias"), (calSO(pU16(p.sfp_txbias), p.sfp_txbias_cal) / 500).toFixed(1) + " mA"]);
        if (hasSfpWord(p.sfp_txpower)) rows.push([t("p_txpower"), tx.toFixed(3) + " mW / " + dBm(tx).toFixed(2) + " dBm"]);
        if (hasSfpWord(p.sfp_rxpower)) rows.push([t("p_rxpower"), rx.toFixed(3) + " mW / " + dBm(rx).toFixed(2) + " dBm"]);
        if (hasState) rows.push([t("p_txfault"), t((Number(p.sfp_state) & 0x4) ? "c_yes" : "c_no")]);
        if (hasState) rows.push([t("p_txdis"), t((Number(p.sfp_state) & 0x80) ? "c_yes" : "c_no")]);
    }
    var losPin = (p.sfp_los != null) ? !!Number(p.sfp_los) : null;
    var losMod = hasState ? !!(Number(p.sfp_state) & 0x2) : null;
    if (losPin != null || losMod != null) {
        var v = (losMod != null && losPin != null && losMod !== losPin) ?
            ("pin=" + losPin + " mod=" + losMod + " !") : t((losMod != null ? losMod : losPin) ? "c_yes" : "c_no");
        rows.push([t("p_rxlos"), v]);
    }
    return rows;
}

function portRows(p) {
    var rows = [
        [t("c_port"), String(p.port)],
        [t("c_type"), p.isSFP ? "SFP" : "RJ45"]
    ];
    if (p.name) rows.push([t("c_name"), p.name]);
    rows.push([t("p_state"), !p.enabled ? t("p_disabled") : (p.link === "DOWN" ? t("c_down") : p.link ? t("p_up") + " " + p.link : "-")]);
    rows.push([t("st_txg"), p.txG == null ? "-" : counterText(p.txG) + " " + t("p_pkts")]);
    rows.push([t("st_txb"), p.txB == null ? "-" : counterText(p.txB) + " " + t("p_pkts")]);
    rows.push([t("st_rxg"), p.rxG == null ? "-" : counterText(p.rxG) + " " + t("p_pkts")]);
    rows.push([t("st_rxb"), p.rxB == null ? "-" : counterText(p.rxB) + " " + t("p_pkts")]);
    if (p.isSFP) {
        if (p.sfp_vendor) rows.push([t("p_module"), [p.sfp_vendor, p.sfp_model, p.sfp_serial].filter(Boolean).join(" / ")]);
        rows.push(...sfpDiagnosticRows(p));
    } else if (p.adv) {
        rows.push([t("p_adv"), p.adv.join(", ").replaceAll("-HD"," " + t("c_half")).replaceAll("-FD"," " + t("c_full")) || "-"]);
    }
    return rows;
}

function detailTable(p) {
    var tb = h("table", { class: "t" });
    portRows(p).forEach(function(r) {
        tb.appendChild(h("tr", null, [h("td", { class: "mut", text: r[0] }), h("td", { text: r[1] })]));
    });
    return tb;
}

function portDetail(i) {
    if (!S.ports[i]) return;
    modal(t("c_port") + " " + (i + 1), detailTable(S.ports[i]));
    S.detail = i;
}

/* "0x00015180" seconds -> "1 d 00:00:00" in the page language */
function fmtUptime(hex) {
    var s = parseInt(hex, 16);

    function p(n) {
        return String(n).padStart(2, "0");
    }
    var t3 = p(Math.floor(s / 3600) % 24) + ":" + p(Math.floor(s / 60) % 60) + ":" + p(s % 60),
        d = Math.floor(s / 86400);
    return d ? t("i_uptime_d", {
        d: d,
        t: t3
    }) : t3;
}

function fmtFirmwareVersion(version, buildDate) {
    if (!version) return version;
    var cleanVersion = version.replace(/-dirty$/, "");
    var date = /^(\d{4})-(\d{2})-(\d{2})(?:\s|$)/.exec(buildDate);
    if (!date) return cleanVersion;
    var compactDate = date[1] + date[2] + date[3];
    return cleanVersion.replace(/-([a-f0-9]{4,})$/, "-" + compactDate + "-$1");
}

function renderInfo() {
    var firmwareVersion = fmtFirmwareVersion(S.info.sw_ver, S.info.build_date);
    var m = [
        ["i_host", "hostname"],
        ["i_ip", "ip_address"],
        ["i_mask", "ip_netmask"],
        ["i_gw", "ip_gateway"],
        ["i_mac", "mac_address"],
        ["i_fw", "sw_ver"],
        ["i_built", "build_date"],
        ["i_uptime", "uptime"],
        ["i_hw", "hw_ver"],
        ["i_pcb", "pcb_ver"],
        ["i_temp", "chip_temp"],
        ["i_flash", "flash_size"]
    ];
    var tb = $("sysinfo").tBodies[0];
    tb.innerHTML = "";
    var row;
    m.forEach(function(r) {
        var v = S.info[r[1]];
        if (r[1] === "sw_ver") v = firmwareVersion;
        if (r[1] === "uptime") v = fmtUptime(v);
        if (v == null || v === "") return;
        if (!row || row.cells.length === 4) row = tb.insertRow();
        row.appendChild(h("th", {text: t(r[0])}));
        row.insertCell().appendChild(h("span", {class: "mono", text: String(v)}));
    });
    if (S.info.hostname) {
        $("brandname").textContent = $("brandname").title = document.title = S.info.hostname;
        // Remembered per switch (each has its own origin) for the login page tab
        try {
            localStorage.setItem("rtl_host", S.info.hostname);
        } catch (e) {}
    }
    $("fver").textContent = firmwareVersion ? "RTLPlayground " + firmwareVersion : "";
}

function pollInfo() {
    return getJSON("/information.json").then(function(j) {
        S.info = j;
        renderInfo()
    });
}

var dashVlans = {};
var dashStp = {};
var dashLags = {};

function dashStatus() {
    var tb = $("dashports").tBodies[0];
    if (tb.rows.length !== S.ports.length) {
        tb.innerHTML = "";
        S.ports.forEach(function() {
            var tr = tb.insertRow();
            for (var c = 0; c < 9; c++) tr.insertCell().className = c >= 3 && c < 7 ? "num" : "";
        });
    }
    S.ports.forEach(function(p, i) {
        var cells = tb.rows[i].cells;
        var rt = p.link && S.rates[p.port - 1] || {};
        cells[0].textContent = portLabel(p);
        cells[1].innerHTML = linkBadge(p);
        cells[2].textContent = dashVlans[p.port] || "-";
        cells[3].textContent = rt.txMbps == null ? "-" : rt.txMbps.toFixed(3);
        cells[4].textContent = rt.rxMbps == null ? "-" : rt.rxMbps.toFixed(3);
        cells[3].title = rt.tx == null ? "" : fmtPps(rt.tx) + " pps";
        cells[4].title = rt.rx == null ? "" : fmtPps(rt.rx) + " pps";
        cells[5].textContent = counterText(p.txB);
        cells[6].textContent = counterText(p.rxB);
        cells[7].textContent = dashStp[p.port] || "-";
        cells[8].textContent = dashLags[p.port] || "-";
    });
}

function dashPollTopology() {
    return Promise.allSettled([
        getJSON("/stp.json").then(function(data) {
            var states = {};
            if (data.on) data.ports.forEach(function(p) {
                var state = p.f & STP_PF.TRIP ? t("stp_trip") :
                    (p.lk ? t("stp_s" + p.st) : t("stp_nolink"));
                (p.mbr || [p.p]).forEach(function(port) { states[port] = state; });
            });
            dashStp = states;
        }),
        getJSON("/lag.json").then(function(data) {
            var groups = {};
            data.lags.forEach(function(group) {
                group.members.forEach(function(port) {
                    var state = group.type === "lacp" ?
                        (group.active_members.includes(port) ? "LACP" : t("lacp_neg")) :
                        t("lag_static");
                    groups[port] = "LAG " + (group.lagNum + 1) + " · " + state;
                });
            });
            dashLags = groups;
        })
    ]);
}

async function dashLoadVlans() {
    var data = await getJSON("/vlanlist.json");
    var members = {};
    for (var vlan of data.vlan) {
        if (curTab !== "dash") return;
        var detail = await getJSON("/vlan.json?vid=" + vlan.id);
        var ports = new Set(detail.tagged_members.concat(detail.untagged_members));
        ports.forEach(function(port) {
            if (!members[port]) members[port] = [];
            members[port].push(vlan.id);
        });
    }
    Object.keys(members).forEach(function(port) {
        members[port] = rangeStr(members[port].sort(function(a, b) { return a - b; }));
    });
    dashVlans = members;
}

var dashRequest;
function dashRefresh() {
    if (dashRequest) return dashRequest;
    dashRequest = Promise.allSettled([
        pollInfo(), pollStatus()
    ]).then(function() {
        if (curTab === "dash")
            return Promise.allSettled([dashPollTopology(), dashLoadVlans()]);
    }).then(function() {
        if (curTab === "dash") dashStatus();
    }).finally(function() { dashRequest = null; });
    return dashRequest;
}

var dashPoller = new Poller(dashRefresh, STATUS_POLL_MS);
tabHooks.dash = {
    enter: function() {
        dashStatus();
        dashRefresh();
        dashPoller.start();
    },
    leave: function() {
        dashPoller.stop();
    },
    status: dashStatus,
};

var SPEEDS = [
    ["auto", "c_auto"],
    ["2g5", "2.5G"],
    ["1g", "1G"],
    ["100m full", "100M full"],
    ["100m half", "100M half"],
    ["10m full", "10M full"],
    ["10m half", "10M half"]
];
var SFPRATES = [
    ["auto", "c_auto"],
    ["10g", "10G"],
    ["2g5", "2.5G"],
    ["1g", "1G"],
    ["100m", "100M"]
];

// Map adv strings to dropdown values for forced speed detection
var SPEED_MAP = {
    "2.5G": "2g5",
    "1G": "1g",
    "100M-FD": "100m full",
    "100M-HD": "100m half",
    "10M-FD": "10m full",
    "10M-HD": "10m half"
};

function speedLabel(s) {
    if (s === "c_auto") return t("c_auto");
    return s.replace(" full", " " + t("c_full")).replace(" half", " " + t("c_half"));
}

function buildPorts() {
    var tb = $("ptable").tBodies[0];
    if (tb.rows.length || !S.n) return;
    S.ports.forEach(function(p) {
        var i = p.port - 1;
        var spd = h("select", {
            class: "in",
            id: "pspd" + i
        });
        (p.isSFP ? SFPRATES : SPEEDS).forEach(function(o) {
            spd.appendChild(h("option", {
                value: o[0],
                text: speedLabel(o[1])
            }));
        });
        var tr = tb.insertRow();
        tr.insertCell().textContent = p.port + (p.isSFP ? " (SFP)" : "");
        tr.insertCell().appendChild(h("input", {
            class: "in",
            id: "pname" + i,
            size: "9",
            maxlength: "15",
            value: p.name || "",
            placeholder: "-"
        }));
        tr.insertCell().id = "plink" + i;
        var mc = tr.insertCell();
        mc.id = "pmac" + i;
        mc.className = "mono";
        mc.textContent = "-";
        tr.insertCell().appendChild(spd);
        var sw = h("label", {
            class: "switch"
        }, [h("input", {
            type: "checkbox",
            id: "pen" + i
        }), h("i")]);
        sw.firstChild.defaultChecked = p.enabled;
        sw.firstChild.checked = p.enabled;
        tr.insertCell().appendChild(sw);
        tr.insertCell().appendChild(h("input", {
            class: "in sm",
            id: "pmtu" + i,
            type: "number",
            min: "64",
            max: "16383",
            value: parseInt(p.mtu, 16),
        }));
        tr.insertCell().appendChild(h("button", {
            class: "ctl",
            text: t("c_apply"),
            onclick: function() {
                applyPort(i)
            }
        }));
        S.mtu[i] = parseInt(p.mtu, 16);
    });
}

function portsStatus() {
    buildPorts();
    S.ports.forEach(function(p) {
        var i = p.port - 1,
            el = $("plink" + i);
        var mc = $("pmac" + i);
        if (mc) mc.textContent = parseInt(p.macs, 16) & 0x1fff;
        if (el) el.innerHTML = linkBadge(p);
        var enabled = $("pen" + i);
        // Follow SFP hotplug unless the switch has an unapplied edit.
        if (p.isSFP && enabled &&
            (enabled.checked === enabled.defaultChecked || enabled.checked === p.enabled)) {
            enabled.defaultChecked = p.enabled;
            enabled.checked = p.enabled;
        }
        var sel = $("pspd" + i),
            v = p.isSFP ? 0 : (p.adv && p.adv.length === 1 ? SPEED_MAP[p.adv[0]] : "auto");
        if (sel && v && document.activeElement !== sel) sel.value = v;
    });
}

function applyPort(i) {
    var p = S.ports[i],
        cmds = [];
    var name = $("pname" + i).value.trim();
    var enabled = $("pen" + i);
    var en = enabled.checked;
    var spd = $("pspd" + i).value;
    var mtu = parseInt($("pmtu" + i).value, 10);
    var oldName = p.name || "";
    if (name !== oldName) {
        if (name && !/^\S{1,15}$/.test(name)) {
            toast(t("pt_name_err"), "err");
            return;
        }
        cmds.push("port " + p.port + " name" + (name ? " " + name : ""));
    }
    if (!en) cmds.push("port " + p.port + " off");
    else if (p.isSFP) {
        if (!p.enabled) cmds.push("port " + p.port + " on");
        cmds.push("sfp " + S.sfpSlot[i] + " " + spd);
    } else cmds.push("port " + p.port + " " + spd);
    if (mtu && mtu !== S.mtu[i]) {
        if (mtu < 64 || mtu > 16383) {
            toast(t("pt_mtu_err"), "err");
            return;
        }
        cmds.push("mtu " + p.port + " " + mtu);
    }
    postCmds(cmds).then(function() {
        if (p.isSFP && enabled.checked === en) enabled.defaultChecked = en;
    }).catch(function() {});
}
tabHooks.ports = {
    enter: function() {
        needPorts(portsStatus)
    },
    status: portsStatus,
};

var STP_PF = {
    EN: 1,
    ADMEDGE: 2,
    AUTOEDGE: 4,
    BPDUG: 8,
    ROOTG: 16,
    FILTER: 32,
    OPEREDGE: 64,
    TRIP: 128
};
var stpSig = "",
    stpCur = null;

function stpSel(id, opts) {
    var s = h("select", {
        class: "in",
        id: id,
        onchange: stpTouch
    });
    opts.forEach(function(o) {
        s.appendChild(h("option", {
            value: o[0],
            text: o[1]
        }))
    });
    return s;
}

function stpTouch() {
    this.closest("tr,.card").dataset.dirty = "1"
}

function fmtBridge(hex) {
    if (!hex || hex.length < 16) return "-";
    return parseInt(hex.slice(0, 4), 16) + " / " + hex.slice(4).replace(/(..)(?=.)/g, "$1:");
}

function stpEnt(pt) {
    pt.lag = pt.p > 100 ? pt.p - 100 : 0
}

function stpKey(pt) {
    return pt.lag ? "L" + pt.lag : String(pt.p)
}

function stpName(pt) {
    return pt.lag ? "LAG" + pt.lag + " (" + rangeStr(pt.mbr) + ")" : String(pt.p)
}

function stpDhms(x) {
    return Math.floor(x / 86400) + "d " + Math.floor(x / 3600) % 24 + "h " + Math.floor(x / 60) % 60 + "m " + x % 60 + "s"
}

function stpPre(k) {
    return k.charAt(0) === "L" ? "stp lag " + k.slice(1) + " " : "stp port " + k + " "
}

function stpBuild(ports) {
    var tb = $("stpcfg").tBodies[0],
        st = $("stpstat").tBodies[0],
        ct = $("stpcnt").tBodies[0];
    tb.innerHTML = "";
    st.innerHTML = "";
    ct.innerHTML = "";
    ports.forEach(function(pt) {
        var p = stpKey(pt);
        var tr = tb.insertRow();
        tr.insertCell().textContent = stpName(pt);
        var sw = h("label", {
            class: "switch"
        }, [h("input", {
            type: "checkbox",
            id: "sten" + p,
            onchange: stpTouch
        }), h("i")]);
        tr.insertCell().appendChild(sw);
        tr.insertCell().appendChild(stpSel("sted" + p, [
            ["auto", t("c_auto")],
            ["on", t("c_on")],
            ["off", t("c_offc")]
        ]));
        tr.insertCell().appendChild(h("input", {
            class: "in",
            id: "stco" + p,
            type: "number",
            min: "0",
            max: "200000000",
            style: "width:9em",
            onchange: stpTouch
        }));
        var pr = [];
        for (var v = 0; v <= 240; v += 16) pr.push([String(v), String(v)]);
        tr.insertCell().appendChild(stpSel("stpr" + p, pr));
        tr.insertCell().appendChild(stpSel("stgu" + p, [
            ["none", t("stp_g_none")],
            ["bpdu", t("stp_g_bpdu")],
            ["root", t("stp_g_root")]
        ]));
        tr.insertCell().appendChild(stpSel("stfi" + p, [
            ["off", t("c_offc")],
            ["on", t("c_on")]
        ]));
        tr.insertCell().appendChild(stpSel("stpp" + p, [
            ["auto", t("c_auto")],
            ["on", t("c_on")],
            ["off", t("c_offc")]
        ]));
        tr.insertCell().appendChild(h("button", {
            class: "ctl",
            text: t("c_apply"),
            onclick: function() {
                stpApplyPort(p)
            }
        }));
        var sr = st.insertRow();
        sr.insertCell().textContent = stpName(pt);
        ["ro", "st", "db", "dp", "dc", "oe", "op", "pv"].forEach(function(k) {
            sr.insertCell().id = "st" + k + p
        });
        sr.insertCell().appendChild(h("button", {
            class: "ctl",
            id: "stmc" + p,
            text: t("stp_mcheck"),
            title: t("stp_mcheck_t"),
            onclick: function() {
                postCmd(stpPre(p) + "mcheck").then(stpLoad).catch(function() {})
            }
        }));
        var cr = ct.insertRow();
        cr.insertCell().textContent = stpName(pt);
        ["rx", "tx", "trx", "ttx", "age"].forEach(function(k) {
            cr.insertCell().id = "sc" + k + p
        });
    });
}

function stpPortVals(pt) {
    var f = pt.f;
    return {
        en: !!(f & STP_PF.EN),
        edge: (f & STP_PF.ADMEDGE) ? "on" : ((f & STP_PF.AUTOEDGE) ? "auto" : "off"),
        cost: parseInt(pt.pc),
        prio: String(pt.prio),
        guard: (f & STP_PF.BPDUG) ? "bpdu" : ((f & STP_PF.ROOTG) ? "root" : "none"),
        filter: (f & STP_PF.FILTER) ? "on" : "off",
        p2p: ["auto", "on", "off"][pt.p2] || "auto",
    };
}

function stpCnt(c) {
    c.ports.forEach(function(pt) {
        stpEnt(pt);
        var p = stpKey(pt);
        if (!$("scrx" + p)) return;
        var v = [0, 1, 2, 3].map(function(k) {
                return parseInt(pt.c.slice(8 * k, 8 * k + 8), 16)
            }),
            age = parseInt(pt.c.slice(32, 36), 16);
        ["rx", "tx", "trx", "ttx"].forEach(function(k, i) {
            $("sc" + k + p).textContent = v[i]
        });
        $("scage" + p).textContent = !v[0] ? "-" : (age === 0xffff ? ">" : "") + Math.floor(age / c.hz);
    });
}

function stpLoad() {
    return getJSON("/stp.json").then(function(s) {
        s.ports.forEach(stpEnt);
        s.ports.sort(function(a, b) {
            return (a.lag - b.lag) || (a.p - b.p)
        });
        var sig = s.ports.map(function(pt) {
            return stpKey(pt) + (pt.hasOwnProperty("mbr") && pt.mbr.join(",") || "");
        }).join();
        if (sig !== stpSig) {
            stpSig = sig;
            stpBuild(s.ports);
        }
        stpCur = s;
        var en = $("stpen");
        if (document.activeElement !== en) en.checked = s.on;
        var msg;
        if (!s.on) msg = t("stp_off_msg");
        else {
            var me = (s.prio * 4096).toString(16).padStart(4, "0") + s.myMac,
                tc = parseInt(s.tc),
                rp = "-";
            s.ports.forEach(function(pt) {
                if (pt.role === 1) rp = stpName(pt)
            });
            msg = t("stp_bridge") + " " + fmtBridge(me) + (s.weRoot ?
                    " (" + t("stp_root_self") + ")" :
                    "; " + t("stp_root") + " " + fmtBridge(s.rootPrio + s.rootMac) + " " + t("stp_via") + " " + rp + ", " + t("stp_cost") + " " + parseInt(s.cost)) +
                "; " + t("stp_tc") + ": " + tc + (tc ? " (" + t("stp_lasttc") + " " + stpDhms(parseInt(s.tcs)) + ")" : "") +
                "; " + t("stp_times") + " " + s.rMaxage + " / " + s.rFwd + " s";
        }
        $("stpids").textContent = msg;
        var bc = $("stpbridge");
        if (!bc.dataset.dirty) {
            $("stpver").value = s.type;
            $("stppcs").value = s.pcs;
            $("stpbh").value = s.bh;
            $("stpprio").value = String(s.prio);
            $("stphello").value = s.hello;
            $("stpmaxage").value = s.maxage;
            $("stpfwd").value = s.fwd;
            $("stptxhold").value = s.txhold;
        }
        s.ports.forEach(function(pt) {
            var p = stpKey(pt);
            var trip = (pt.f & STP_PF.TRIP) ? " " + badge(t("stp_trip"), "bad", t("stp_trip_t")) : "";
            $("stro" + p).textContent = s.on && pt.role ? t("stp_r" + pt.role) : "-";
            $("stst" + p).innerHTML = s.on ? (pt.lk ? badge(t("stp_s" + pt.st), pt.st === 3 ? "ok" : "") : badge(t("stp_nolink"))) + trip : "-";
            $("stdb" + p).textContent = s.on ? fmtBridge(pt.db) : "-";
            $("stdp" + p).textContent = s.on ? parseInt(pt.dp.slice(0, 2), 16) + "." + parseInt(pt.dp.slice(2), 16) : "-";
            $("stdc" + p).textContent = s.on ? parseInt(pt.dc) : "-";
            $("stoe" + p).textContent = s.on ? t((pt.f & STP_PF.OPEREDGE) ? "c_yes" : "c_no") : "-";
            $("stop" + p).textContent = s.on ? t(pt.p2 === 2 ? "c_no" : "c_yes") : "-";
            $("stpv" + p).textContent = s.on && pt.role ? (s.type == "rstp" && !pt.lg ? "RSTP" : "STP") : "-";
            $("stmc" + p).disabled = !(s.on && pt.role && s.type == "rstp");
            var row = $("sten" + p).closest("tr");
            if (row.dataset.dirty) return;
            var v = stpPortVals(pt);
            $("sten" + p).checked = v.en;
            $("sted" + p).value = v.edge;
            $("stco" + p).value = v.cost;
            $("stpr" + p).value = v.prio;
            $("stgu" + p).value = v.guard;
            $("stfi" + p).value = v.filter;
            $("stpp" + p).value = v.p2p;
        });
        if ($("stpcntd").open) return getJSON("/stpcnt.json").then(stpCnt);
    }).catch(function() {});
}

function stpApplyPort(p) {
    var cur = null;
    (stpCur ? stpCur.ports : []).forEach(function(pt) {
        if (stpKey(pt) === p) cur = stpPortVals(pt)
    });
    var cost = parseInt($("stco" + p).value, 10);
    if (isNaN(cost) || cost < 0 || cost > 200000000) {
        toast(t("stp_cost_err"), "err");
        return;
    }
    var w = {
        en: $("sten" + p).checked,
        edge: $("sted" + p).value,
        cost: cost,
        prio: $("stpr" + p).value,
        guard: $("stgu" + p).value,
        filter: $("stfi" + p).value,
        p2p: $("stpp" + p).value
    };
    var cmds = [],
        pre = stpPre(p);
    if (!cur || w.edge !== cur.edge) cmds.push(pre + "edge " + w.edge);
    if (!cur || w.cost !== cur.cost) cmds.push(pre + "cost " + w.cost);
    if (!cur || w.prio !== cur.prio) cmds.push(pre + "prio " + w.prio);
    if (!cur || w.guard !== cur.guard) cmds.push(pre + "guard " + w.guard);
    if (!cur || w.filter !== cur.filter) cmds.push(pre + "filter " + w.filter);
    if (!cur || w.p2p !== cur.p2p) cmds.push(pre + "p2p " + w.p2p);
    if (!cur || w.en !== cur.en) cmds.push(pre + (w.en ? "on" : "off"));
    delete $("sten" + p).closest("tr").dataset.dirty;
    if (!cmds.length) return;
    postCmds(cmds).then(stpLoad).catch(function() {});
}
$("stpbridge").addEventListener("change", function() {
    this.dataset.dirty = "1"
});
$("stpbapply").addEventListener("click", function() {
    var s = stpCur || {},
        cmds = [];
    var ver = $("stpver").value,
        prio = $("stpprio").value;
    if (ver !== s.type) cmds.push("stp version " + ver);
    if (prio !== String(s.prio)) cmds.push("stp prio " + prio);
    if ($("stppcs").value !== s.pcs) cmds.push("stp pathcost " + $("stppcs").value);
    if ($("stpbh").value !== s.bh) cmds.push("stp bpdu " + $("stpbh").value);
    [
        ["stphello", "hello"],
        ["stpmaxage", "maxage"],
        ["stpfwd", "fwd"],
        ["stptxhold", "txhold"]
    ].forEach(function(f) {
        var v = $(f[0]).value;
        if (String(v) !== String(s[f[1]])) cmds.push("stp " + f[1] + " " + v);
    });
    delete $("stpbridge").dataset.dirty;
    if (!cmds.length) return;
    postCmds(cmds).then(stpLoad).catch(function() {});
});
$("stpen").addEventListener("change", function() {
    var el = this,
        want = el.checked;
    el.checked = !want;
    confirmModal(t(want ? "stp_en_q" : "stp_dis_q"), t(want ? "stp_en_d" : "stp_dis_d"),
        function() {
            postCmd("stp " + (want ? "on" : "off")).then(stpLoad).catch(function() {})
        });
});
(function() {
    var sel = $("stpprio");
    for (var i = 0; i < 16; i++) sel.appendChild(h("option", {
        value: String(i),
        text: i + " (" + (i * 4096) + ")"
    }));
})();
$("stpcntd").addEventListener("toggle", function() {
    if (this.open) stpLoad()
});
var stpPoller = new Poller(stpLoad, 3000);
tabHooks.stp = {
    enter: function() {
        stpPoller.start()
    },
    leave: function() {
        stpPoller.stop()
    }
};

var MIB = [
    "Interface in Octets", 8, "", 0, "Interface out Octets", 8, "", 0,
    "Interface in Unicast Pkts", 8, "", 0, "Interface in Multicast Pkts", 8, "", 0,
    "Interface in Broadcast Pkts", 8, "", 0, "Interface out Unicast Pkts", 8, "", 0,
    "Interface out Multicast Pkts", 8, "", 0, "Interface out Broadcast Pkts", 8, "", 0,
    "Interface out discards", 4, "802.1d Tp Port in discards", 4,
    "802.3 Single collision frames", 4, "802.3 Multi collision frames", 4,
    "802.3 Deferred transmissions", 4, "802.3 Late collisions", 4,
    "802.3 Excessive collisions", 4, "802.3 Symbol errors", 4,
    "802.3 Control in unknown opcodes", 4, "802.3 In Pause frames", 4,
    "802.3 Out Pause frames", 4, "Ether drop events", 4,
    "TX Ether Broadcast Pkts", 4, "TX Ether Multicast Pkts", 4,
    "TX Ether CRC Align errors", 4, "RX Ether CRC Align errors", 4,
    "TX Ether Undersized Pkts", 4, "RX Ether Undersized Pkts", 4,
    "TX Ether Oversized Pkts", 4, "RX Ether Oversized Pkts", 4,
    "TX Ether Fragments", 4, "RX Ether fragments", 4,
    "TX Ether Jabbers", 4, "RX Ether Jabbers", 4,
    "TX Ether Collisions", 4, "TX Ether Pkts 64 Octets", 4, "RX Ether Pkts 64 Octets", 4,
    "TX Ether 65-127 Octets", 4, "RX Ether 65-127 Octets", 4,
    "TX Ether Pkts 128-255 Octets", 4, "RX Ether Pkts 128-255 Octets", 4,
    "TX Ether Pkts 256-511 Octets", 4, "RX Ether Pkts 256-511 Octets", 4,
    "TX Ether Pkts 512-1023 Octets", 4, "RX Ether Pkts 512-1023 Octets", 4,
    "TX Ether Pkts 1024-1518 Octets", 4, "RX Ether Pkts 1024-1518 Octets", 4,
    "", 4, "RX Ether Undersized Drop Pkts", 4,
    "TX Ether Pkts >1518 Octets", 4, "RX Ether Pkts >1518 Octets", 4,
    "TX Ether Pkts too large", 4, "RX Ether Pkts too large", 4,
    "TX Ether Flexible Octets Set 1", 4, "RX Ether Flexible Octets Set 1", 4,
    "TX Ether Flexible Octets CRC Set 1", 4, "RX Ether Flexible Octets CRC Set 1", 4,
    "TX Ether Flexible Octets Set 0", 4, "RX Ether Flexible Octets Set 0", 4,
    "TX Ether Flexible Octets CRC Set 0", 4, "RX Ether Flexible Octets CRC Set 0", 4,
    "Length Field Errors", 4, "False Carriers", 4, "Undersized Octets", 4, "Framing Errors", 4,
    "", 4, "RX MAC Discards", 4, "RX MAC IPG Short Drop", 4, "", 4,
    "802.1d TP Learned Entry Discards", 4,
    "Egress Queue 7 Dropped Pkts", 4, "Egress Queue 6 Dropped Pkts", 4,
    "Egress Queue 5 Dropped Pkts", 4, "Egress Queue 4 Dropped Pkts", 4,
    "Egress Queue 3 Dropped Pkts", 4, "Egress Queue 2 Dropped Pkts", 4,
    "Egress Queue 1 Dropped Pkts", 4, "Egress Queue 0 Dropped Pkts", 4,
    "Egress Queue 7 Out Pkts", 4, "Egress Queue 6 Out Pkts", 4,
    "Egress Queue 5 Out Pkts", 4, "Egress Queue 4 Out Pkts", 4,
    "Egress Queue 3 Out Pkts", 4, "Egress Queue 2 Out Pkts", 4,
    "Egress Queue 1 Out Pkts", 4, "Egress Queue 0 Out Pkts", 4,
    "TX Good Counter", 8, "", 0, "RX Good Counter", 8, "", 0,
    "RX Error Counter", 4, "TX Error Counter", 4,
    "TX Good Counter PHY", 8, "", 0, "RX Good Counter PHY", 8, "", 0,
    "RX Error Counter PHY", 4, "TX Error Counter PHY", 4,
];
/* counters.json returns 64-bit hex words; two 32-bit counters share one word */
function decodeCounters(s) {
    var out = [];
    for (var i = 0; i < MIB.length; i += 4) {
        if (MIB[i] === "" && MIB[i + 1] === 8) continue;
        var w = BigInt(s[i / 4] || "0x0");
        if (MIB[i + 1] === 8) out.push([MIB[i], w]);
        else {
            if (MIB[i] !== "") out.push([MIB[i], w >> 32n]);
            if (MIB[i + 2] !== "") out.push([MIB[i + 2], w & 4294967295n]);
        }
    }
    return out;
}
var ctrPoll = null;

function showCounters(i) {
    var body = h("div");
    var bar = h("div", {
        style: "display:flex;gap:12px;align-items:center;margin-bottom:10px"
    });
    var nz = h("input", {
        type: "checkbox",
        checked: ""
    });
    var auto = h("input", {
        type: "checkbox"
    });
    bar.appendChild(h("label", null, [nz, document.createTextNode(" " + t("st_nonzero"))]));
    bar.appendChild(h("label", null, [auto, document.createTextNode(" " + t("st_autoref"))]));
    var wrap = h("div", {
        class: "scrollx"
    });
    body.appendChild(bar);
    body.appendChild(wrap);

    function load() {
        return getJSON("/counters.json?port=" + (i + 1)).then(function(s) {
            var rows = decodeCounters(s);
            var tb = h("table", {
                class: "t"
            });
            tb.appendChild(h("tr", null, [h("th", {
                text: t("st_counter")
            }), h("th", {
                class: "num",
                text: t("st_value")
            })]));
            rows.forEach(function(r) {
                if (nz.checked && r[1] === 0n) return;
                tb.appendChild(h("tr", null, [h("td", {
                    text: r[0]
                }), h("td", {
                    class: "num mono",
                    text: r[1].toString()
                })]));
            });
            wrap.innerHTML = "";
            wrap.appendChild(tb);
        });
    }
    nz.addEventListener("change", load);
    if (ctrPoll) ctrPoll.stop();
    ctrPoll = new Poller(function() {
        return auto.checked ? load() : Promise.resolve()
    }, 2500);
    ctrPoll.start();
    load().catch(function() {
        wrap.textContent = t("st_fail")
    });
    modal(t("c_port") + " " + (i + 1) + ": " + t("st_counters"), body,
        [h("button", {
                class: "ctl",
                text: t("c_refresh"),
                onclick: function() {
                    load()
                }
            }),
            h("button", {
                class: "ctl pri",
                text: t("c_close"),
                onclick: function() {
                    ctrPoll.stop();
                    closeModal()
                }
            })
        ]);
}

function statsStatus() {
    var tb = $("stable").tBodies[0];
    if (tb.rows.length !== S.n) {
        tb.innerHTML = "";
        for (var i = 0; i < S.n; i++)(function(i) {
            var tr = tb.insertRow();
            for (var c = 0; c < 7; c++) tr.insertCell().className = c >= 3 ? "num" : "";
            tr.insertCell().appendChild(h("button", {
                class: "ctl",
                text: t("st_details"),
                onclick: function() {
                    showCounters(i)
                }
            }));
        })(i);
    }
    S.ports.forEach(function(p) {
        var r = tb.rows[p.port - 1];
        if (!r) return;
        r.cells[0].textContent = p.port;
        r.cells[1].textContent = p.name || "";
        r.cells[2].innerHTML = linkBadge(p);
        r.cells[3].textContent = counterText(p.txG);
        r.cells[4].textContent = counterText(p.txB);
        r.cells[5].textContent = counterText(p.rxG);
        r.cells[6].textContent = counterText(p.rxB);
    });
}
tabHooks.stats = {
    leave: function() {
        if (ctrPoll) ctrPoll.stop()
    },
    status: statsStatus,
};

function rangeStr(list) {
    if (!list.length) return "-";
    var parts = [],
        s = list[0],
        e = list[0];
    for (var i = 1; i <= list.length; i++) {
        if (list[i] === e + 1) {
            e = list[i];
            continue
        }
        parts.push(s === e ? String(s) : s + "-" + e);
        s = e = list[i];
    }
    return parts.join(", ");
}

function vlanRefresh() {
    var tb = $("vtable").tBodies[0];
    tb.style = "cursor:pointer;"
    return getJSON("/vlanlist.json").then(function(d) {
        var vl = d.vlan || [];
        $("vmgmtcur").dataset.id = d.mgmt;
        $("vempty").style.display = vl.length ? "none" : "";
        tb.innerHTML = "";
        var p = Promise.resolve();
        vl.forEach(function(v) {
            p = p.then(function() {
                return getJSON("/vlan.json?vid=" + v.id).catch(function() {
                    return null
                })
            }).then(function(d) {
                var tr = tb.insertRow();
                tr.onclick = function(e) {
                    e.preventDefault();
                    vlanLoad(v.id);
                };
                var l = h("a", {
                    href: "#vlan",
                    text: String(v.id) + ($("vmgmtcur").dataset.id == v.id ? " (" + t("v_mgmt") + ")" : ""),
                    "data-id": v.id,
                    "data-name": v.name
                });
                tr.insertCell().appendChild(l);
                tr.insertCell().textContent = v.name || "";
                if (!d) {
                    for (var c = 0; c < 4; c++) tr.insertCell().textContent = "?";
                } else {
                    tr.insertCell().textContent = rangeStr(d.tagged_members.concat(d.untagged_members).sort());
                    tr.insertCell().textContent = rangeStr(d.tagged_members);
                    tr.insertCell().textContent = rangeStr(d.untagged_members);
                    tr.insertCell().textContent = rangeStr(d.pvid);
                    l.dataset.t = d.tagged_members;
                    l.dataset.u = d.untagged_members;
                }
                var act = tr.insertCell();
                act.onclick = function(e) {
                    e.stopPropagation()
                };
                act.appendChild(h("button", {
                    class: "ctl",
                    text: t("v_rename"),
                    title: t("v_rename_t"),
                    onclick: function() {
                        var body = h("div");
                        body.appendChild(h("p", null, [
                            h("label", {
                                class: "row"
                            }, [
                                h("span", {
                                    class: "lb",
                                    "data-i18n": "c_name"
                                }, [document.createTextNode(t("c_name"))]),
                                h("input", {
                                    id: "nvlrename",
                                    class: "in",
                                    size: "12",
                                    maxlength: "15",
                                    "data-i18n-p": "v_optional",
                                    value: (v.name || "")
                                })
                            ])
                        ]));
                        modal("Rename VLAN " + v.id, body, [h("button", {
                            class: "ctl pri",
                            text: t("v_rename_t"),
                            onclick: function() {
                                if (!validVlanName($("nvlrename").value)) return;
                                postCmd(vlan2str(v.id, $("nvlrename").value, mySplit(l.dataset.t), mySplit(l.dataset.u))).then(function() {
                                    closeModal();
                                    vlanRefresh()
                                });
                            }
                        })]);
                    },
                }));
                if (v.id == $("vmgmtcur").dataset.id) {
                    act.appendChild(h("span", {
                        class: "ctl",
                        title: t("v_mgmt_tt"),
                        class: "hint",
                        style: "color: var(--fg2); font-size: 150%; padding-left: 10px;"
                    }, [document.createTextNode("\u{1F6C8}")]));
                } else {
                    act.appendChild(h("button", {
                        class: "ctl",
                        text: "\u2715",
                        title: t("v_del_t"),
                        style: "margin-left: 5px;",
                        onclick: function() {
                            confirmModal(t("v_del_q", {
                                n: v.id
                            }), t("v_del_d"), function() {
                                postCmd("vlan " + v.id + " d").then(vlanRefresh).catch(function() {});
                            });
                        }
                    }));
                }
            }).catch(function() {});
        });
        return p;
    });
}

function buildVlanEdit() {
    var tb = $("vedit").tBodies[0];
    if (tb.rows.length || !S.n) return;
    var hd = tb.insertRow();
    hd.insertCell().className = "mut";
    var rN = tb.insertRow();
    rN.insertCell().textContent = t("c_name");
    var rM = tb.insertRow();
    rM.insertCell().textContent = t("v_member");
    var rP = tb.insertRow();
    rP.insertCell().textContent = t("v_pvid");
    for (var p = 1; p <= S.n; p++)(function(p) {
        hd.insertCell().innerHTML = '<b>' + p + '</b>';
        var seg = h("span", {
            class: "seg",
            id: "vm" + p
        });
        ["-", "U", "T"].forEach(function(s, ix) {
            seg.appendChild(h("button", {
                text: s,
                "data-v": ix,
                onclick: function() {
                    seg.querySelectorAll("button").forEach(function(b) {
                        b.classList.remove("on")
                    });
                    this.classList.add("on");
                }
            }));
        });
        seg.children[0].classList.add("on");
        rN.insertCell().appendChild(document.createTextNode((S.ports.filter(x => x.port == p)[0]).name));
        rM.insertCell().appendChild(seg);
        rP.insertCell().appendChild(h("span", {
            id: "vp" + p
        }));
    })(p);
}

function segVal(p) {
    return Number($("vm" + p).querySelector("button.on").getAttribute("data-v"));
}

function segSet(p, v) {
    $("vm" + p).querySelectorAll("button").forEach(function(b, i) {
        b.classList.toggle("on", i === v)
    });
}

function vlanLoad(vid) {
    if (!vid || vid < 1 || vid > 4094) {
        toast(t("v_vid_err"), "err");
        return;
    }
    getJSON("/vlan.json?vid=" + vid).then(function(d) {
        $("vtitle").innerText = "VLAN " + vid + (d.name ? " (" + (d.name) + ")" : "");
        $("vtitle").dataset.id = vid;
        $("vtitle").dataset.name = d.name;
        for (var p = 1; p <= S.n; p++) {
            var setVal = 0;
            if(d.untagged_members.includes(p)){setVal = 1;}
            if(d.tagged_members.includes(p)){setVal = 2;}
            segSet(p, setVal);
            $("vp" + p).innerText = d.pvid.includes(p) ? "Y" : "N";
        }
        $("vmgmtpromote").checked = ($("vmgmtcur").dataset.id == vid);
        toast(t("v_loaded", {
            n: vid
        }), "ok");
        for (const vlanRow of $("vtable").tBodies[0].rows) {
            vlanRow.className = vlanRow.firstChild.firstChild.dataset.id == vid ? "sel" : "";
        }
    }).catch(function() {
        toast(t("v_notfound", {
            n: vid
        }), "err")
    });
}

function vlan2str(i, n, t, u) {
    return ("vlan " + i + (n ? " " + n : "") + " " + t.map((x) => x + "t").concat(u).join(" ")).trim();
}

function pvidcmd(i, p) {
    return "pvid " + p + " " + i;
}

function mySplit(a) {
    if (a.trim() == "") return [];
    return a.trim().split(",");
}

function vlanApply() {
    var vid = $("vtitle").dataset.id;
    var vname = $("vtitle").dataset.name;
    if (!vid || vid < 1 || vid > 4094) {
        toast(t("v_vid_err"), "err");
        return;
    }
    var top_cmds = [],
        tail_cmds = [],
        vlansPerPort = [],
        thisVlanInStructure = {
            id: vid,
            tagged: [],
            untagged: []
        };
    for (var p = 1; p <= S.n; p++) {
        var v = segVal(p);
        vlansPerPort[p] = {
            t: [],
            u: []
        };
        if (v === 1) {
            thisVlanInStructure.untagged.push(p);
            vlansPerPort[p].u.push(vid);
        } else if (v === 2) {
            thisVlanInStructure.tagged.push(p);
            vlansPerPort[p].t.push(vid);
        }
    }
    if (thisVlanInStructure.tagged.length + thisVlanInStructure.untagged.length == 0) {
        toast(t("v_nomember"), "err");
        return;
    }
    for (const vlanRow of $("vtable").tBodies[0].rows) {
        var rowData = vlanRow.firstChild.firstChild.dataset,
            rowUntagged = mySplit(rowData.u),
            rowTagged = mySplit(rowData.t);
        if (rowData.id == vid) continue;
        for (const newVlanPort of thisVlanInStructure.untagged) {
            if (rowUntagged.includes("" + newVlanPort)) rowUntagged.splice(rowUntagged.indexOf("" + newVlanPort), 1);
        }
        for (const rut of rowUntagged) {
            vlansPerPort[rut].u.push(rowData.id);
        }
        for (const rt of rowTagged) {
            vlansPerPort[rt].t.push(rowData.id)
        }
        top_cmds.push(vlan2str(rowData.id, rowData.name, rowTagged, rowUntagged));
    }
    tail_cmds.push(vlan2str(vid, vname, thisVlanInStructure.tagged, thisVlanInStructure.untagged));

    for (p in vlansPerPort) {
        /*park all ports with only tagged membership*/
        if (vlansPerPort[p].u.length == 0 && vlansPerPort[p].t.length > 0) {
            tail_cmds.push(pvidcmd(0, p));
        }
    }
    for (const up of thisVlanInStructure.untagged) {
        tail_cmds.push(pvidcmd(vid, up));
    }
    if ($("vmgmtpromote").checked) {
        /*must be the last command*/
        tail_cmds.push("vlan " + vid + " mgmt");
    }
    var cmd = top_cmds.concat(tail_cmds);
    postCmd(cmd.join("\n"), true).then(function() {
        toast(t("t_cmds", {
            n: cmd.length
        }), "ok")
    }).then(vlanRefresh).catch(function() {}).then(function() {
        vlanLoad(vid)
    });
}
$("vapply").addEventListener("click", vlanApply);
$("vlan_add").addEventListener("click", function() {
    var body = h("div");
    body.appendChild(h("p", null, [
        h("label", {
            class: "row"
        }, [
            h("span", {
                class: "lb",
                "data-i18n": "v_vid"
            }, [document.createTextNode(t("v_vid"))]),
            h("input", {
                id: "nvlid",
                class: "in sm",
                type: "number",
                min: "1",
                max: "4094"
            })
        ])
    ]));
    body.appendChild(h("p", null, [
        h("label", {
            class: "row"
        }, [
            h("span", {
                class: "lb",
                "data-i18n": "c_name"
            }, [document.createTextNode(t("c_name"))]),
            h("input", {
                id: "nvlname",
                class: "in",
                size: "12",
                maxlength: "15",
                "data-i18n-p": "v_optional"
            })
        ])
    ]));
    modal("Add VLAN", body, [h("button", {
        class: "ctl pri",
        text: t("v_add"),
        onclick: addVlan
    })]);
});

function validVlanName(n) {
    if (n && (!/^[a-zA-Z]\w*$/.test(n) || n == "d" || n == "mgmt")) {
        toast(t("v_name_err"), "err");
        return false;
    }
    return true;
}

function addVlan() {
    var vid = parseInt($("nvlid").value, 10);
    if (!(vid >= 1 && vid <= 4094)) {
        toast(t("v_vid_err"), "err");
        return;
    }
    for (const r of $("vtable").tBodies[0].rows) {
        if (r.firstChild.firstChild.dataset.id == vid) {
            toast(t("v_vid_dup"), "err");
            return;
        }
    }
    var name = $("nvlname").value;
    if (!validVlanName(name)) return false;
    var cmd = "vlan " + vid + (name ? " " + name : "");
    postCmd(cmd).then(function() {
        closeModal();
        vlanRefresh().then(function() {
            vlanLoad(vid)
        });
    }).catch(function() {});
}
tabHooks.vlan = {
    enter: function() {
        needPorts(function() {
            buildVlanEdit();
            vlanRefresh().catch(function() {}).then(function() {
                VlanInit();
            })
        })
    },
};

function VlanInit() {
    vlanLoad($("vtable").tBodies[0].firstChild.firstChild.firstChild.dataset.id)
};
var l2Rows = [],
    l2SortCol = "ip",
    l2SortDir = 1,
    l2Gen = 0;

function l2Load() {
    var seen = {},
        all = [],
        idx = 0,
        guard = 0,
        gen = ++l2Gen;

    function step() {
        return getJSON("/l2.json?idx=" + idx).then(function(s) {
            if (gen !== l2Gen) throw new Error("stale");
            if (!s.length) return all;
            var wrapped = false;
            s.forEach(function(e) {
                e.idx = parseInt(e.idx, 16);
                if (seen[e.idx]) {
                    wrapped = true;
                    return;
                }
                seen[e.idx] = 1;
                e.vlan = parseInt(e.vlan, 16);
                e.stat = e.type === "s";
                e.pport = e.port === 0 ? "CPU" : e.port;
                e.where = e.lag ? "LAG" + e.lag : String(e.pport);
                all.push(e);
            });
            if (wrapped || ++guard > 140) return all;
            idx = s[s.length - 1].idx + 1;
            return step();
        });
    }
    return step();
}

function l2Key(e) {
    if (l2SortCol === "ip") {
        // Keep rows without an IPv4 address last in either direction.
        if (!e.ip) return Infinity * l2SortDir;
        return e.ip.split(".").reduce(function(value, octet) {
            return value * 256 + Number(octet);
        }, 0);
    }
    if (l2SortCol === "pport") {
        if (e.pport === "CPU") return 1e6;
        return e.lag ? 1000 + e.lag : Number(e.pport);
    }
    if (l2SortCol === "vlan") return e.vlan;
    if (l2SortCol === "stat") return e.stat ? 1 : 0;
    return e.mac;
}

function l2Fetch() {
    $("l2count").textContent = t("l2_loading");
    var loading = l2Load(),
        gen = l2Gen;
    return loading.then(function(all) {
        return getJSON("/dhcp_bindings.json").catch(function() {
            return [];
        }).then(function(bindings) {
            if (gen !== l2Gen) return;
            var byClient = {};
            bindings.forEach(function(binding) {
                byClient[binding.vlan + "/" + binding.mac.toLowerCase()] = binding;
            });
            all.forEach(function(e) {
                if (e.pport === "CPU") return;
                var binding = byClient[e.vlan + "/" + e.mac.toLowerCase()];
                if (binding) {
                    e.ip = binding.ip;
                    e.hostname = binding.hostname;
                }
            });
            l2Rows = all;
            l2Render();
        });
    }).catch(function(e) {
        if (gen === l2Gen && e.message !== "stale") $("l2count").textContent = t("l2_failed")
    });
}

var l2StaticRows = $("l2-static-table").tBodies[0];
var l2StaticEntries = {};
var l2StaticLimit = 16;
var l2StaticLoaded = false;
var l2StaticBusy = false;

function l2StaticFreeSlot() {
    var used = new Set(Array.from(l2StaticRows.rows, function(row) { return +row.dataset.slot; }));
    for (var slot = 1; slot <= l2StaticLimit; slot++)
        if (!used.has(slot)) return slot;
    return 0;
}

function l2StaticSyncButtons() {
    $("l2-static-add").disabled = !l2StaticLoaded || l2StaticBusy || !l2StaticFreeSlot();
}

function l2StaticCommand(command, update) {
    if (l2StaticBusy) return;
    l2StaticBusy = true;
    l2StaticSyncButtons();
    return postCmd(command).then(function() {
        update();
        if (curTab === "l2") return l2Fetch();
    }).catch(function(err) {
        toast(err.message, "err");
    }).finally(function() {
        l2StaticBusy = false;
        l2StaticSyncButtons();
    });
}

function l2StaticSave(slot, entry, update) {
    var command = "l2 static " + slot + " " + entry.vlan + " " + entry.mac + " " + entry.port;
    var bytes = new TextEncoder().encode(entry.hostname);
    if (bytes.length) {
        var hex = Array.from(bytes, function(byte) { return byte.toString(16).padStart(2, "0"); }).join("");
        command += " name=" + hex;
    }
    return l2StaticCommand(command, function() {
        l2StaticEntries[slot] = entry;
        update();
    });
}

function l2StaticAddRow(slot, entry) {
    var row = l2StaticRows.insertRow();
    row.dataset.slot = slot;
    var mac = h("input", {class: "in mono", maxlength: "17", spellcheck: "false", "aria-label": "MAC"});
    var hostname = h("input", {class: "in", maxlength: "40", spellcheck: "false", "aria-label": t("l2_static_name")});
    var vlan = h("input", {class: "in sm", type: "number", min: "1", max: "4094", "aria-label": "VLAN"});
    var port = h("select", {class: "in", "aria-label": t("c_port")});
    S.ports.forEach(function(p) {
        port.appendChild(h("option", {value: String(p.port), text: portLabel(p)}));
    });
    [mac, hostname, vlan, port].forEach(function(input) { row.insertCell().appendChild(input); });
    if (entry) {
        mac.value = entry.mac;
        hostname.value = entry.hostname;
        vlan.value = entry.vlan;
        port.value = entry.port;
    } else {
        vlan.value = 1;
    }
    mac.readOnly = vlan.readOnly = Boolean(entry);
    var apply = h("button", {class: "ctl", text: t("c_apply"), onclick: function() {
        var address = mac.value.trim().toLowerCase().replace(/-/g, ":");
        var note = hostname.value.trim();
        if (!/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(address) ||
            (parseInt(address.slice(0, 2), 16) & 1) || address === "00:00:00:00:00:00" ||
            !vlan.value || !vlan.reportValidity() || !port.value) {
            toast(t("l2_static_invalid"), "err");
            return;
        }
        if (new TextEncoder().encode(note).length > 40) {
            toast(t("l2_static_name_limit"), "err");
            return;
        }
        l2StaticSave(slot, {mac: address, vlan: +vlan.value, port: +port.value, hostname: note}, function() {
            mac.value = address;
            mac.readOnly = vlan.readOnly = true;
        });
    }});
    var remove = h("button", {class: "ctl", text: t("c_delete"), onclick: function() {
        if (l2StaticBusy) return;
        if (!l2StaticEntries[slot]) {
            row.remove();
            l2StaticSyncButtons();
            return;
        }
        l2StaticCommand("l2 static " + slot + " delete", function() {
            delete l2StaticEntries[slot];
            row.remove();
        });
    }});
    row.insertCell().appendChild(h("div", {style: "display:flex;gap:8px"}, [apply, remove]));
    l2StaticSyncButtons();
    if (!entry) mac.focus();
}

function l2StaticLoad() {
    if (l2StaticBusy || l2StaticLoaded) return;
    l2StaticBusy = true;
    return postCmd("l2 static", true).then(function(response) {
        if (!/^Static MAC entries$/m.test(response.body)) throw new Error(t("l2_failed"));
        response.body.split("\n").forEach(function(line) {
            var m = line.match(/^l2 static (\d+) (\d+) ([\da-f:]+) (\d+)(?: name=([\da-f]+))?$/i);
            if (!m) return;
            var bytes = m[5] ? Uint8Array.from(m[5].match(/../g), function(byte) { return parseInt(byte, 16); }) : new Uint8Array(0);
            var entry = {vlan: +m[2], mac: m[3].toLowerCase(), port: +m[4], hostname: new TextDecoder().decode(bytes)};
            l2StaticEntries[+m[1]] = entry;
            l2StaticAddRow(+m[1], entry);
        });
        l2StaticLoaded = true;
        $("l2-static-status").hidden = true;
        l2Render();
    }).catch(function(error) {
        var status = $("l2-static-status");
        status.textContent = error.message;
        status.hidden = false;
    }).finally(function() {
        l2StaticBusy = false;
        l2StaticSyncButtons();
    });
}

$("l2-static-add").addEventListener("click", function() {
    var slot = l2StaticFreeSlot();
    if (slot && !l2StaticBusy) l2StaticAddRow(slot);
});

function l2Promote(entry) {
    var slot = l2StaticFreeSlot();
    if (!slot) {
        toast(t("l2_static_full"), "err");
        return;
    }
    var saved = {mac: entry.mac.toLowerCase(), vlan: entry.vlan, port: entry.pport, hostname: (entry.hostname || "").slice(0, 40)};
    l2StaticSave(slot, saved, function() { l2StaticAddRow(slot, saved); });
}

function l2Render() {
    var f = $("l2filter").value.toLowerCase();
    var tb = $("l2table").tBodies[0];
    tb.innerHTML = "";
    var configured = new Set(Object.values(l2StaticEntries).map(function(entry) {
        return entry.vlan + "/" + entry.mac;
    }));
    var rows = l2Rows.filter(function(entry) {
        return !entry.stat || !configured.has(entry.vlan + "/" + entry.mac.toLowerCase());
    }).sort(function(a, b) {
        var x = l2Key(a),
            y = l2Key(b);
        return ((x > y) - (x < y)) * l2SortDir || ((a.mac > b.mac) - (a.mac < b.mac));
    });
    $("l2table").querySelectorAll("th[data-sort]").forEach(function(th) {
        th.querySelector(".arrow").textContent = th.dataset.sort === l2SortCol ? (l2SortDir > 0 ? " \u25b2" : " \u25bc") : "";
    });
    var shown = 0;
    rows.forEach(function(e) {
        var ty = t(e.stat ? "l2_static" : "l2_learned");
        var hay = (e.mac + " " + (e.ip || "") + " " + (e.hostname || "") + " " + e.vlan + " " + e.where + " " + ty).toLowerCase();
        if (f && hay.indexOf(f) < 0) return;
        shown++;
        var tr = tb.insertRow();
        tr.insertCell().textContent = e.where;
        tr.insertCell().className = "mono";
        tr.cells[1].textContent = e.mac;
        var ip = tr.insertCell();
        ip.className = "mono";
        ip.textContent = e.ip || "\u2014";
        tr.insertCell().textContent = e.hostname || "\u2014";
        tr.insertCell().textContent = e.vlan;
        tr.insertCell().textContent = ty;
        var dc = tr.insertCell();
        if (!e.stat && typeof e.pport === "number" && e.pport > 0) dc.appendChild(h("button", {
            class: "ctl",
            text: "\u2715",
            title: t("l2_del_t"),
            onclick: function() {
                getJSON("/l2_del.json?idx=" + e.idx).then(function() {
                    l2Rows = l2Rows.filter(function(x) {
                        return x !== e
                    });
                    l2Render();
                }).catch(function() {});
            }
        }));
        if (l2StaticLoaded && !e.stat && typeof e.pport === "number" && e.pport > 0)
            dc.appendChild(h("button", {
                class: "ctl",
                style: "margin-left:8px",
                text: t("l2_static_pin"),
                onclick: function() { l2Promote(e); }
            }));
    });
    $("l2count").textContent = shown + " / " + rows.length + " " + t("l2_entries");
}
$("l2table").querySelectorAll("th[data-sort]").forEach(function(th) {
    th.addEventListener("click", function() {
        var c = th.dataset.sort;
        l2SortDir = (c === l2SortCol) ? -l2SortDir : 1;
        l2SortCol = c;
        l2Render();
    });
});
function l2Aging(cmd) {
    var input = $("l2aging"), apply = $("l2aging-apply");
    apply.disabled = true;
    input.disabled = true;
    return postCmd(cmd, true).then(function(r) {
        var value = r.body.match(/^MAC aging time: (\d+) s/m);
        if (!value) return;
        input.value = value[1];
        if (cmd !== "l2 aging") toast(t("t_applied", {c: t("l2_aging")}), "ok");
    }).catch(function(error) {
        toast(error.message, "err");
    }).finally(function() {
        input.disabled = false;
        apply.disabled = false;
    });
}

$("l2aging-form").addEventListener("submit", function(event) {
    event.preventDefault();
    var input = $("l2aging");
    if (!input.disabled && input.reportValidity()) l2Aging("l2 aging " + input.valueAsNumber);
});
$("l2filter").addEventListener("input", l2Render);
$("l2refresh").addEventListener("click", function() {
    l2StaticLoad();
    l2Fetch();
});
$("l2flush").addEventListener("click", function() {
    confirmModal(t("l2_flush_q"), "", function() {
        postCmd("l2 forget").then(function() {
            setTimeout(l2Fetch, 500)
        }).catch(function() {});
    });
});
tabHooks.l2 = {
    enter: function() {
        l2Aging("l2 aging");
        needPorts(function() {
            l2StaticLoad();
            l2Fetch();
        })
    },
    leave: function() {
        l2Gen++
    }
};

function buildMirror() {
    var sel = $("mport");
    if (sel.options.length) return;
    for (var p = 1; p <= S.n; p++) sel.appendChild(h("option", {
        value: p,
        text: t("c_port") + " " + p
    }));
    var tb = $("mtable").tBodies[0];
    var hd = tb.insertRow();
    hd.insertCell().className = "mut";
    var r = tb.insertRow();
    r.insertCell().textContent = t("m_mirror");
    for (var q = 1; q <= S.n; q++)(function(q) {
        hd.insertCell().innerHTML = "<b>" + q + "</b>";
        var seg = h("span", {
            class: "seg",
            id: "mm" + q
        });
        ["-", "RX", "TX", t("m_both")].forEach(function(s, ix) {
            seg.appendChild(h("button", {
                text: s,
                "data-v": ix,
                onclick: function() {
                    seg.querySelectorAll("button").forEach(function(b) {
                        b.classList.remove("on")
                    });
                    this.classList.add("on");
                }
            }));
        });
        seg.children[0].classList.add("on");
        r.insertCell().appendChild(seg);
    })(q);
}

function mirrorLoad() {
    return getJSON("/mirror.json").then(function(m) {
        $("mstate").textContent = t(m.enabled ? "m_active" : "c_off");
        $("mstate").className = "badge " + (m.enabled ? "ok" : "");
        if (m.enabled) $("mport").value = m.mirrorPort;
        for (var p = 1; p <= S.n; p++) {
            var v = (m.mirror_rx.includes(p) ? 1 : 0) + (m.mirror_tx.includes(p) ? 2: 0);
            $("mm" + p).querySelectorAll("button").forEach(function(b, i) {
                b.classList.toggle("on", i === v)
            });
        }
    });
}
$("mapply").addEventListener("click", function() {
    var mp = $("mport").value,
        cmd = "mirror " + mp,
        any = false;
    for (var p = 1; p <= S.n; p++) {
        if (String(p) === mp) continue;
        var v = Number($("mm" + p).querySelector("button.on").getAttribute("data-v"));
        if (v === 1) {
            cmd += " " + p + "r";
            any = true;
        } else if (v === 2) {
            cmd += " " + p + "t";
            any = true;
        } else if (v === 3) {
            cmd += " " + p;
            any = true;
        }
    }
    if (!any) {
        toast(t("m_none"), "err");
        return;
    }
    postCmd(cmd).then(mirrorLoad).catch(function() {});
});
$("moff").addEventListener("click", function() {
    postCmd("mirror off").then(mirrorLoad).catch(function() {});
});
tabHooks.mirror = {
    enter: function() {
        needPorts(function() {
            buildMirror();
            mirrorLoad().catch(function() {})
        })
    }
};

var isoAllow = [];

function isoBox(r, c) {
    return $("iso" + r + "_" + c)
}

function isoMark() {
    for (var r = 1; r <= S.n; r++) {
        var full = true;
        for (var c = 1; c <= S.n + 1; c++) {
            var b = isoBox(r, c);
            if (b && !b.checked) full = false;
        }
        $("isoh" + r).style.color = full ? "" : "var(--bad)";
    }
}

function isoTouch() {
    $("isotbl").dataset.dirty = "1";
    isoMark()
}

function isoTh(row, txt, attrs) {
    var e = h("th", attrs);
    e.textContent = txt;
    row.appendChild(e);
    return e
}

function buildIso() {
    var tb = $("isotbl");
    if (tb.tBodies[0].rows.length) return;
    var h1 = tb.tHead.insertRow(),
        h2 = tb.tHead.insertRow();
    isoTh(h1, t("iso_from"), {
        rowspan: "2"
    });
    isoTh(h1, t("iso_to"), {
        colspan: String(S.n),
        style: "text-align:center"
    });
    isoTh(h1, "CPU", {
        rowspan: "2"
    });
    for (var c = 1; c <= S.n; c++) isoTh(h2, String(c), {
        style: "text-align:center"
    });
    for (var r = 1; r <= S.n; r++) {
        var tr = tb.tBodies[0].insertRow();
        isoTh(tr, String(r), {
            id: "isoh" + r
        });
        for (c = 1; c <= S.n + 1; c++) {
            var td = tr.insertCell();
            td.style.textAlign = "center";
            if (r === c) {
                td.className = "mut";
                td.textContent = "\u2022";
                continue;
            }
            td.appendChild(h("input", {
                type: "checkbox",
                id: "iso" + r + "_" + c,
                onchange: isoTouch
            }));
        }
    }
}

function isoLoad() {
    return getJSON("/isolation.json").then(function(s) {
        isoAllow = s;
        if ($("isotbl").dataset.dirty) return;
        s.forEach(function(e) {
            for (var c = 1; c <= S.n; c++) {
                var b = isoBox(e.port, c);
                if (b) b.checked = e.allow.includes(c);
            }
            var cpu = isoBox(e.port, S.n + 1);
            if (cpu) cpu.checked = e.allow.includes(0);
        });
        isoMark();
    });
}

function isoArray(r) {
    var m = [];
    for (var c = 1; c <= S.n; c++) {
        var b = isoBox(r, c);
        if (r === c || (b && b.checked)) { m.push(c); }
    }
    var cpu = isoBox(r, S.n + 1);
    if (cpu && cpu.checked) { m.push(0); }
    return m;
}
$("isoapply").addEventListener("click", function() {
    var cmds = [];
    for (var r = 1; r <= S.n; r++) {
        var cur = [];
        isoAllow.forEach(function(e) {
            if (e.port === r) cur = e.allow;
        });

        if (isoArray(r).sort().join(",") === cur.sort().join(",")) continue;

        var cmd = "isolate " + r;
        for (var c = 1; c <= S.n; c++) {
            var b = isoBox(r, c);
            if (r === c || (b && b.checked)) cmd += " " + c;
        }
        var cpu = isoBox(r, S.n + 1);
        if (cpu && cpu.checked) cmd += " 0";
        cmds.push(cmd);
    }
    delete $("isotbl").dataset.dirty;
    if (!cmds.length) {
        isoLoad().catch(function() {});
        return;
    }
    postCmds(cmds).then(isoLoad).catch(function() {});
});
$("isoall").addEventListener("click", function() {
    for (var r = 1; r <= S.n; r++)
        for (var c = 1; c <= S.n + 1; c++) {
            var b = isoBox(r, c);
            if (b) b.checked = true;
        }
    isoTouch();
});
tabHooks.isolate = {
    enter: function() {
        needPorts(function() {
            buildIso();
            isoLoad().catch(function() {})
        })
    }
};

function lagRefreshPortLocks(lagPortOwner) {
    for (var g = 1; g <= 4; g++) {
        for (var p = 1; p <= S.n; p++) {
            var cb = $("lg" + g + "p" + p);
            if (lagPortOwner[p] !== 0 && lagPortOwner[p] !== g) {
              cb.checked = false;
              cb.disabled = true;
            } else {
              cb.disabled = false;
            }
        }
    }
}

var HASHF = ["spa", "smac", "dmac", "sip", "dip", "sport", "dport"];
function buildLag() {
    var w = $("lagwrap");
    if (w.children.length) return;
    for (var g = 1; g <= 4; g++)(function(g) {
        var card = h("div", { class: "card" });
        card.appendChild(h("h2", { text: "LAG " + g }));
        var mr = h("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px", class: "small" });
        mr.appendChild(h("span", { class: "mut", text: t("lag_mode") }));
        var ms = h("select", { class: "in", id: "lgm" + g });
        ms.appendChild(h("option", { value: "static", text: t("lag_static") }));
        ms.appendChild(h("option", { value: "lacp", text: "LACP" }));
        ms.addEventListener("change", function() {
            $("lgs" + g).textContent = ms.value === "lacp" ? t("lacp_hint") : ""
        });
        mr.appendChild(ms);
        mr.appendChild(h("span", { class: "small mono", id: "lgs" + g, style: "display:inline-blocck;margin-left:10px"}));
        card.appendChild(mr);
        var pr = h("div", { style: "display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px", class: "small"});
        pr.appendChild(h("span", { class: "mut", text: t("c_port") + ":" }));
        for (var p = 1; p <= S.n; p++) {
            pr.appendChild(h("label", null, [
                h("input", {type: "checkbox",id: "lg" + g + "p" + p}), 
                document.createTextNode(" " + p + " "),
            ]))
        };
        card.appendChild(pr);
        
        var hr = h("div", { style: "display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px", class: "small" });
        hr.appendChild(h("span", { class: "mut", text: t("lag_hash") }));
        HASHF.forEach(function(f) {
            hr.appendChild(h("label", null, [h("input", {
                type: "checkbox",
                id: "lg" + g + "h" + f
            }), document.createTextNode(" " + f + " ")]));
        });
        card.appendChild(hr);
        card.appendChild(h("button", { class: "ctl pri", text: t("c_apply"),
            onclick: function() {
                lagApply(g)
            }
        }));
        card.addEventListener("change", function() { card.dataset.dirty = "1" });
        w.appendChild(card);
    })(g);
}

var lacpCfg = [0, 0, 0, 0, 0];
function lagLoad() {
    return getJSON("/lag.json").then(function(s) {
        var lagPortOwner = Array(S.n + 1).fill(0);
        s.lags.forEach(function(l) {
            var g = l.lagNum + 1;
            l.members.forEach(function(p) {
                lagPortOwner[p] = g;
            })
        });
        s.lags.forEach(function(l) {
            var g = l.lagNum + 1;
            if ($("lgm" + g).closest(".card").dataset.dirty) return;
            for (var p = 1; p <= S.n; p++) {
                $("lg" + g + "p" + p).checked = lagPortOwner[p]===g;
            };
            
            $("lgm" + g).value = l.type;
            $("lgs" + g).textContent = l.type == "lacp" ? t("lacp_agg") + " " + (l.valid ? l.aggregator : "(" + t("lacp_neg") + ")") + ", " + t("lacp_members") + " " + l.active_members.join(" ") : "";
            lacpCfg[g] = l.type=="lacp";
            var hash = parseInt(l.hash, 16);
            HASHF.forEach(function(f, i) {
                $("lg" + g + "h" + f).checked = !!((hash >> i) & 1)
            });
        });
        lagRefreshPortLocks(lagPortOwner);
        
        var tb = $("lacptbl").tBodies[0];
        tb.innerHTML = "";
        s.ports.forEach(function(p) {
            if (p.lag === 255) return;
            var tr = tb.insertRow();
            [p.p, p.lag + 1, p.a, p.pt, p.rs, parseInt(p.rx, 16), p.psys].forEach(function(v) {
                tr.insertCell().textContent = v
            });
        });
    });
}

function lagApply(g) {
    var lacp = $("lgm" + g).value === "lacp",
        cmd = "lag " + g + (lacp ? " lacp" : ""),
        n = 0,
        pre = [];
    delete $("lgm" + g).closest(".card").dataset.dirty;
    for (var p = 1; p <= S.n; p++)
        if ($("lg" + g + "p" + p).checked) {
            cmd += " " + p;
            n++;
        }
    if (!lacp && lacpCfg[g]) pre.push("lag " + g + " lacp off");
    if (lacp && !n) cmd = "lag " + g + " lacp off";
    if (!n && !lacp) {
        confirmModal(t("lag_clear_q", {
            n: g
        }), t("lag_clear_d"), function() {
            postCmds(pre.concat(["lag " + g + " d"])).then(lagLoad).catch(function() {console.error("ERROR LOADING LAG")});
        });
        return;
    }
    var hcmd = "laghash " + g,
        nh = 0;
    HASHF.forEach(function(f) {
        if ($("lg" + g + "h" + f).checked) {
            hcmd += " " + f;
            nh++;
        }
    });
    var cmds = pre.concat([cmd]);
    if (nh) cmds.push(hcmd);
    postCmds(cmds).then(lagLoad).catch(function() {});
}
var lagPoller = new Poller(function() {
    return lagLoad().catch(function() {})
}, 3000);
tabHooks.lag = {
    enter: function() {
        needPorts(function() {
            buildLag();
            lagPoller.start()
        })
    },
    leave: function() {
        lagPoller.stop()
    }
};

function lldpLoad() {
    return getJSON("/lldp.json").then(function(s) {
        $("lldp_en").checked = s.on;
        var tb = $("lldp_table").tBodies[0];
        tb.innerHTML = "";
        byPort(s.portStatus).forEach(function(p) {
            var tr = tb.insertRow();
            tr.insertCell().textContent = p.port;
            tr.insertCell().textContent = p.name;
            var sw = h("label", {
                class: "switch"
            }, [
                h("input", {
                    type: "checkbox",
                    onchange: function() {
                        postCmd("port " + p.port + " lldp " + (this.checked ? "permit" : "block"))
                            .then(function() {
                                setTimeout(lldpLoad, 300)
                            }).catch(function() {});
                    }
                }), h("i")
            ]);
            sw.firstChild.checked = p.permitted;
            tr.insertCell().appendChild(sw);
        });
    });
}

$("lldp_en").addEventListener("change", function() {
    var el = this;
    postCmd("lldp " + (el.checked ? "on" : "off")).catch(function() {
        el.checked = !el.checked
    });
});
tabHooks.lldp = {
    enter: lldpLoad
};

function eeeLoad() {
    return getJSON("/eee.json").then(function(s) {
        var tb = $("etable").tBodies[0];
        tb.innerHTML = "";
        byPort(s).forEach(function(p) {
            var tr = tb.insertRow();
            tr.insertCell().textContent = p.port + (p.isSFP ? " (SFP)" : "");
            if (p.isSFP) {
                for (var c = 0; c < 3; c++) tr.insertCell().textContent = "-";
                tr.insertCell().textContent = t("e_na");
                return;
            }
            tr.insertCell().textContent = p.advertised.join(", ");
            tr.insertCell().textContent = p.linkPartner.join(", ");
            tr.insertCell().innerHTML = p.active ? badge(t("e_active"), "ok") : badge(t("e_idle"));
            var on = p.advertised.length != 0;
            var sw = h("label", { class: "switch" }, [
                h("input", {
                    type: "checkbox",
                    onchange: function() {
                        postCmd("eee " + (this.checked ? "on" : "off") + " " + p.port)
                            .then(function() {
                                setTimeout(eeeLoad, 300)
                            }).catch(function() {});
                    }
                }), h("i")
            ]);
            sw.firstChild.checked = on;
            tr.insertCell().appendChild(sw);
        });
    });
}
var eeePoller = new Poller(function() {
    return eeeLoad()
}, 4000);
tabHooks.eee = {
    enter: function() {
        eeePoller.start()
    },
    leave: function() {
        eeePoller.stop()
    }
};

function bwLoad() {
    return getJSON("/bandwidth.json").then(function(s) {
        var tb = $("btable").tBodies[0];
        tb.innerHTML = "";
        byPort(s).forEach(function(p) {
            var n = p.port;
            var iOn = p.iLimited, eOn = p.eLimited;
            var iM = (parseInt(p.iBW) * 16 / 1000),
                eM = (parseInt(p.eBW) * 16 / 1000);
            var tr = tb.insertRow();
            tr.insertCell().textContent = n;
            var icb = h("input", { type: "checkbox", id: "bwi" + n });
            icb.checked = iOn;
            tr.insertCell().appendChild(icb);
            var iin = h("input", {
                class: "in sm",
                id: "bwiv" + n,
                type: "number",
                min: "0.016",
                max: "10000",
                step: "any"
            });
            if (iOn) iin.value = +iM.toFixed(3);
            tr.insertCell().appendChild(iin);
            var msel = h("select", { class: "in", id: "bwm" + n }, [
                h("option", { value: "fc", text: t("bw_fc") }),
                h("option", { value: "drop", text: t("bw_drop") }),
            ]);
            msel.value = p.iAction;
            tr.insertCell().appendChild(msel);
            var ecb = h("input", { type: "checkbox", id: "bwe" + n });
            ecb.checked = eOn;
            tr.insertCell().appendChild(ecb);
            var ein = h("input", {
                class: "in sm",
                id: "bwev" + n,
                type: "number",
                min: "0.016",
                max: "10000",
                step: "any"
            });
            if (eOn) ein.value = +eM.toFixed(3);
            tr.insertCell().appendChild(ein);
            tr.insertCell().appendChild(h("button", { class: "ctl", text: t("c_apply"),
                onclick: function() {
                    bwApply(n)
                }
            }));
        });
    });
}
/* The bw command takes kbit/s and converts to 16-kbit register steps itself. */
function bwHex(mbit) {
    var kbit = Math.round(mbit * 1000);
    if (!(kbit >= 16 && kbit <= 10000000)) return null;
    var x = kbit.toString(16).padStart(4, "0");
    return x.length % 2 ? "0" + x : x;
}

function bwApply(n) {
    var cmds = [];
    if ($("bwi" + n).checked) {
        var ih = bwHex(parseFloat($("bwiv" + n).value));
        if (!ih) {
            toast(t("bw_in_err"), "err");
            return;
        }
        cmds.push("bw in " + n + " " + ih);
        cmds.push("bw in " + n + " " + $("bwm" + n).value);
    } else cmds.push("bw in " + n + " off");
    if ($("bwe" + n).checked) {
        var eh = bwHex(parseFloat($("bwev" + n).value));
        if (!eh) {
            toast(t("bw_out_err"), "err");
            return;
        }
        cmds.push("bw out " + n + " " + eh);
    } else cmds.push("bw out " + n + " off");
    postCmds(cmds).then(bwLoad).catch(function(){});
}
var SC_TYPES = ["bcast", "mcast", "ucast", "umcast"],
    scSig = "";

function scLoad() {
    return getJSON("/storm.json").then(function(s) {
        var tb = $("sctable").tBodies[0];
        byPort(s);
        var sig = s.map(function(p) {
            return p.port
        }).join();
        if (sig !== scSig) {
            scSig = sig;
            tb.innerHTML = "";
            s.forEach(function(p) {
                var n = p.port,
                    tr = tb.insertRow();
                tr.id = "scr" + n;
                tr.addEventListener("input", function() { tr.dataset.dirty = "1" });
                tr.addEventListener("change", function() { tr.dataset.dirty = "1" });
                tr.insertCell().textContent = n;
                SC_TYPES.forEach(function(ty) {
                    tr.insertCell().appendChild(h("span", { style: "display:flex;gap:4px" }, [
                        h("input", { class: "in sm", id: "scv" + ty + n, type: "number", min: "1", step: "1" }),
                        h("select", { class: "in", id: "scu" + ty + n }, [
                            h("option", { value: "pps", text: "pps" }),
                            h("option", { value: "kbps", text: "kbit/s" }),
                        ]),
                    ]));
                });
                tr.insertCell().appendChild(h("button", {
                    class: "ctl",
                    text: t("c_apply"),
                    onclick: function() {
                        scApply(n)
                    }
                }));
            });
        }
        s.forEach(function(p) {
            var n = p.port;
            if ($("scr" + n).dataset.dirty) return;
            SC_TYPES.forEach(function(v, k) {
                var on = p[v]["enabled"],
                    pps = p[v]["unit"] == "pps",
                    raw = parseInt(p[v]["rate"]);
                var inp = $("scv" + v + n),
                    sel = $("scu" + v + n);
                inp.value = on ? raw : "";
                sel.value = on && !pps ? "kbps" : "pps";
                inp.dataset.cur = on ? inp.value + " " + sel.value : "off";
            });
        });
    });
}

function scApply(n) {
    var cmds = [];
    for (var k = 0; k < SC_TYPES.length; k++) {
        var ty = SC_TYPES[k],
            inp = $("scv" + ty + n),
            u = $("scu" + ty + n).value,
            v = inp.value.trim(),
            want = "off";
        if (inp.validity.badInput) {
            toast(t("sc_err"), "err");
            return;
        }
        if (v !== "" && v !== "0") {
            var x = Number(v);
            if (!Number.isInteger(x) || x < 1 || (u === "pps" && x > 1048575) || (u === "kbps" && x > 10000000)) {
                toast(t("sc_err"), "err");
                return;
            }
            want = x + " " + u;
        }
        if (want !== inp.dataset.cur) cmds.push("storm " + n + " " + ty + " " + want);
    }
    delete $("scr" + n).dataset.dirty;
    if (!cmds.length) return;
    postCmds(cmds).then(scLoad).catch(function() {});
}
tabHooks.bw = {
    enter: function() {
        needPorts(function() {
            bwLoad().then(scLoad).catch(function() {})
        })
    }
};

setupAcl();

var IPRE = /^(\d{1,3}\.){3}\d{1,3}$/;

function okIp(s) {
    if (!IPRE.test(s)) return false;
    return s.split(".").every(function(o) {
        return +o <= 255
    });
}

function sysLoad() {
    pollInfo().then(function() {
        $("sy-ip").value = S.info.ip_address || "";
        $("sy-mask").value = S.info.ip_netmask || "";
        var secondary = S.info.ip2_address && S.info.ip2_address !== "0.0.0.0";
        $("sy-ip2").value = secondary ? S.info.ip2_address : "";
        $("sy-mask2").value = secondary ? S.info.ip2_netmask : "";
        $("sy-gw").value = S.info.ip_gateway || "";
        $("sy-host").value = S.info.hostname || "";
        $("sy-mac-current").textContent = S.info.mac_address || "–";
        $("sy-mode").value = S.info.ip_source === "dhcp" ? "dhcp" : "static";
        syModeUi();
        var sl = (S.info.syslog_server || "").split(":");
        if (sl[0] && sl[0] !== "0.0.0.0") $("sy-sysip").value = sl[0];
        if (sl[1]) $("sy-sysport").value = sl[1];
        if (S.info.session_timeout) $("sy-sesstmo").value = S.info.session_timeout;
    }).catch(function() {});
    cfgReload();
    dnsLoad();
}

var dhcpServerVlans = [];

function dhcpBytes(text) {
    return (text.match(/../g) || []).map(function(pair) { return parseInt(pair, 16); });
}

function dhcpHex(bytes) {
    return bytes.map(function(value) { return value.toString(16).padStart(2, "0"); }).join("");
}

function dhcpServerFields() {
    var running = S.info.dhcp_server;
    var vlan = +$("dhcpd-vlan").value;
    $("dhcpd-address-row").style.display = vlan && vlan !== +S.info.management_vlan ? "" : "none";
    ["vlan", "address", "first", "last"].forEach(function(name) {
        $("dhcpd-" + name).disabled = running;
    });
    var mode = +$("dhcpd-option-mode").value;
    $("dhcpd-option-value").disabled = !mode;
    $("dhcpd-option-value").maxLength = mode === 2 ? 32 : 64;
}

function dhcpServerRender() {
    if (typeof S.info.dhcp_settings !== "string") return;
    var bytes = dhcpBytes(S.info.dhcp_settings);
    var vlan = bytes[0] * 256 + bytes[1];
    var select = $("dhcpd-vlan");
    var vlans = dhcpServerVlans.slice();
    if (vlan && !vlans.includes(vlan)) vlans.push(vlan);
    select.replaceChildren(h("option", {value: 0, text: t("dhcpd_management")}));
    vlans.forEach(function(vid) {
        select.appendChild(h("option", {value: vid, text: "VLAN " + vid}));
    });
    select.value = vlan;
    var addresses = ["address", "gateway", "dns1", "dns2"].map(function(name, index) {
        var ip = bytes.slice(4 + index * 4, 8 + index * 4);
        $("dhcpd-" + name).value = ip.some(Boolean) ? ip.join(".") : "";
        return $("dhcpd-" + name).value;
    });
    var prefix = (addresses[0] || S.info.ip_address).split(".").slice(0, 3).join(".") + ".";
    $("dhcpd-first").value = prefix + bytes[20];
    $("dhcpd-last").value = prefix + (bytes[20] + bytes[21] - 1);
    $("dhcpd-lease").value = bytes[2] * 256 + bytes[3];
    $("dhcpd-option-mode").value = bytes[22];
    $("dhcpd-option-value").value = bytes[22] === 2
        ? String.fromCharCode.apply(null, bytes.slice(23)) : dhcpHex(bytes.slice(23));
    var dhcpClient = S.info.ip_source === "dhcp";
    $("dhcpd-on").checked = S.info.dhcp_server;
    $("dhcpd-on").disabled = dhcpClient;
    $("dhcpd-client-note").hidden = !dhcpClient;
    $("dhcpd-controls").disabled = false;
    dhcpServerFields();
}

tabHooks["dhcp-server"] = {
    enter: function() {
        Promise.all([pollInfo(), getJSON("/vlanlist.json")]).then(function(results) {
            var vlans = results[1];
            dhcpServerVlans = (vlans.vlan || []).map(function(entry) { return Number(entry.id); });
            S.info.management_vlan = vlans.mgmt;
            dhcpServerRender();
        }).catch(function(error) { toast(error.message, "err"); });
    }
};

$("dhcpd-vlan").addEventListener("change", dhcpServerFields);
$("dhcpd-option-mode").addEventListener("change", function() {
    $("dhcpd-option-value").value = "";
    dhcpServerFields();
});

$("dhcpd-apply").addEventListener("click", function() {
    var enabled = $("dhcpd-on").checked;
    var vlan = +$("dhcpd-vlan").value;
    var management = S.info.management_vlan;
    var first = $("dhcpd-first").value.trim(), last = $("dhcpd-last").value.trim();
    var lease = $("dhcpd-lease").valueAsNumber;
    var fields = ["address", "gateway", "dns1", "dns2"].map(function(name) {
        return $("dhcpd-" + name).value.trim();
    });
    if (!vlan || vlan === +management) fields[0] = "";
    var server = fields[0] || S.info.ip_address;
    var prefix = server.split(".").slice(0, 3).join(".");
    var start = +first.split(".")[3], end = +last.split(".")[3];
    if (fields.some(function(ip) { return ip && !okIp(ip); }) || !okIp(first) || !okIp(last) ||
            first.split(".").slice(0, 3).join(".") !== prefix ||
            last.split(".").slice(0, 3).join(".") !== prefix ||
            start < 1 || end > 254 || end < start ||
            !Number.isInteger(lease) || lease < 1 || lease > 65535) {
        toast(t("dhcpd_pool_error"), "err");
        return;
    }
    var mode = +$("dhcpd-option-mode").value;
    var value = $("dhcpd-option-value").value;
    if (mode === 1) value = value.replace(/\s+/g, "");
    if ((mode === 1 && !/^(?:[0-9a-f]{2}){1,32}$/i.test(value)) ||
            (mode === 2 && !/^[ -~]{1,32}$/.test(value))) {
        toast(t("dhcpd_option_error"), "err");
        return;
    }
    var bytes = [vlan >> 8, vlan & 255, lease >> 8, lease & 255];
    fields.forEach(function(ip) {
        bytes = bytes.concat((ip || "0.0.0.0").split(".").map(Number));
    });
    bytes.push(start, end - start + 1, mode);
    if (mode === 1) bytes = bytes.concat(dhcpBytes(value));
    if (mode === 2) bytes = bytes.concat(Array.from(value, function(ch) { return ch.charCodeAt(0); }));
    var config = dhcpHex(bytes);
    var commands = [];
    if (S.info.dhcp_server && !enabled) commands.push("dhcpd off");
    if (config !== S.info.dhcp_settings.toLowerCase()) commands.push("dhcpd settings " + config);
    if (!S.info.dhcp_server && enabled) commands.push("dhcpd on");
    if (!commands.length) return;
    $("dhcpd-controls").disabled = true;
    postCmds(commands).catch(function(error) {
        toast(error.message, "err");
    }).then(pollInfo).then(function() {
        S.info.management_vlan = management;
        dhcpServerRender();
    }).catch(function(error) {
        toast(error.message, "err");
        $("dhcpd-controls").disabled = false;
    });
});

tabHooks["dhcp-snooping"] = {
    enter: function() {
        pollInfo().then(function() {
            return S.n ? undefined : pollStatus();
        }).then(dhcpSnoopRender).catch(function(error) {
            toast(error.message, "err");
        });
    }
};

function dhcpSnoopRender() {
    if (typeof S.info.dhcp_snoop !== "boolean") return;
    var container = $("dhcp-snoop-trust-ports");
    container.textContent = "";
    S.ports.forEach(function(port) {
        var checkbox = h("input", { type: "checkbox", value: port.port });
        checkbox.checked = S.info.dhcp_trusted_ports.includes(port.port);
        container.appendChild(h("label", null, [checkbox, document.createTextNode(String(port.port))]));
    });
    $("dhcp-snoop-on").checked = S.info.dhcp_snoop;
    $("dhcp-snoop-apply").disabled = true;
    $("dhcp-snoop").disabled = false;
}

$("dhcp-snoop").addEventListener("change", function() {
    $("dhcp-snoop-apply").disabled = false;
});
$("dhcp-snoop-apply").addEventListener("click", function() {
    var enabled = $("dhcp-snoop-on").checked;
    var ports = Array.from($("dhcp-snoop-trust-ports").querySelectorAll("input:checked"), function(input) {
        return Number(input.value);
    }).sort(function(a, b) { return a - b; });
    if (enabled && !ports.length) {
        toast(t("sy_dhcp_trust_required"), "err");
        return;
    }
    var trusted = new Set(S.info.dhcp_trusted_ports);
    var commands = [];
    if (!enabled && S.info.dhcp_snoop) commands.push("dhcp snooping off");
    if (ports.length !== trusted.size || ports.some(function(port) { return !trusted.has(port); }))
        commands.push("dhcp snooping trust " + (ports.join(" ") || "none"));
    if (enabled && !S.info.dhcp_snoop) commands.push("dhcp snooping on");
    if (!commands.length) {
        this.disabled = true;
        return;
    }
    var apply = this;
    var controls = $("dhcp-snoop");
    controls.disabled = true;
    postCmds(commands).catch(function(error) {
        toast(error.message, "err");
    }).then(pollInfo).then(dhcpSnoopRender).catch(function(error) {
        toast(error.message, "err");
        apply.disabled = false;
        controls.disabled = false;
    });
});

function dnsLoad() {
    return api("/cmd", {
        method: "POST",
        body: "dns"
    }).then(function(r) {
        var m = r.body.match(/DNS servers ([\d.]+) ([\d.]+), from DHCP ([\d.]+)/);
        if (!m) return;

        function v(x) {
            return x === "0.0.0.0" ? "" : x
        }
        $("sy-dns1").value = v(m[1]);
        $("sy-dns2").value = v(m[2]);
        $("sy-dnsdhcp").textContent = m[3] === "0.0.0.0" ? "" : t("sy_dns_dhcp", {
            ip: m[3]
        });
    }).catch(function() {});
}

function managementMac(value) {
    if (!/^[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}$/i.test(value)) return "";
    var normalized = value.toLowerCase().replace(/-/g, ":");
    // Match the firmware's management MAC validation.
    if ((parseInt(normalized.slice(0, 2), 16) & 1) || normalized.startsWith("00:00:00:")) return "";
    return normalized;
}

function managementMacUi() {
    $("sy-mac-row").hidden = $("sy-mac-mode").value !== "custom";
}
$("sy-mac-mode").addEventListener("change", managementMacUi);
$("sy-mac-save").addEventListener("click", function() {
    var custom = $("sy-mac-mode").value === "custom";
    var mac = custom ? managementMac($("sy-mac").value.trim()) : "";
    if (custom && !mac) {
        toast(t("sy_mac_error"), "err");
        return;
    }
    saveRunningConfig(mac);
});

function cfgParseKnown(txt) {
    var syslog = false;
    var mac = "";
    txt.split(/\r?\n/).forEach(function(l) {
        l = l.trim();
        if (/^syslog on$/.test(l)) syslog = true;
        if (/^syslog off$/.test(l)) syslog = false;
        var match = /^mac\s+(\S+)$/.exec(l);
        if (match) mac = managementMac(match[1]) || mac;
    });
    $("sy-syslog").checked = syslog;
    $("sy-mac-mode").value = mac ? "custom" : "auto";
    $("sy-mac").value = mac;
    managementMacUi();
    $("sy-mac-mode").disabled = $("sy-mac-save").disabled = false;
}
function syModeUi() {
    var dhcp = $("sy-mode").value === "dhcp";
    ["sy-ip", "sy-mask", "sy-gw", "sy-dns1", "sy-dns2"].forEach(function(id) {
        $(id).disabled = dhcp;
    });
}
$("sy-mode").addEventListener("change", syModeUi);
$("sy-apply").addEventListener("click", function() {
    var dhcp = $("sy-mode").value === "dhcp",
        ip = $("sy-ip").value.trim(),
        mask = $("sy-mask").value.trim(),
        gw = $("sy-gw").value.trim();
    if (!dhcp && (!okIp(ip) || !okIp(mask) || !okIp(gw))) {
        toast(t("sy_ip_err"), "err");
        return;
    }
    var d1 = $("sy-dns1").value.trim(),
        d2 = $("sy-dns2").value.trim();
    if (!dhcp && ((d1 && !okIp(d1)) || (d2 && !okIp(d2)))) {
        toast(t("sy_dns_err"), "err");
        return;
    }
    var cmds = [];
    var hn = $("sy-host").value.trim();
    if (hn && hn !== S.info.hostname) {
        if (!/^[\x21-\x7e]{1,23}$/.test(hn) || /["\\]/.test(hn)) {
            toast(t("sy_host_err"), "err");
            return;
        }
        cmds.push("hostname " + hn);
    }
    var toDhcp = dhcp && S.info.ip_source !== "dhcp";
    if (toDhcp) cmds.push("dns server 0.0.0.0\nip dhcp");
    else if (!dhcp) cmds.push("ip " + ip + "\nnetmask " + mask + "\ngw " + gw + "\ndns server " + (d1 || "0.0.0.0") + (d2 ? " " + d2 : ""));
    if (!cmds.length) return;
    var changingIp = !dhcp && ip !== S.info.ip_address;
    confirmModal(toDhcp ? t("sy_dhcp_q") : t("sy_net_q"), toDhcp ? t("sy_dhcp_d") : changingIp ? t("sy_net_d", {
        ip: ip
    }) : "", function() {
        postCmds(cmds).then(function() {
            if (changingIp) toast(t("sy_ip_changed", {
                ip: ip
            }), "ok");
            else sysLoad();
        }).catch(function() {});
    });
});
$("sy-ip2-apply").addEventListener("click", function() {
    var address = $("sy-ip2").value.trim();
    var mask = $("sy-mask2").value.trim();
    if ((address || mask) && (!okIp(address) || !okIp(mask))) {
        toast(t("sy_ip2_error"), "err");
        return;
    }
    var button = this;
    button.disabled = true;
    postCmd(address ? "ip2 " + address + " " + mask : "ip2 off").then(function() {
        sysLoad();
    }).catch(function(error) {
        toast(error.message, "err");
    }).finally(function() {
        button.disabled = false;
    });
});
["igmp", "mld"].forEach(function(protocol) {
    var input = $(protocol + "-enabled");
    var apply = $(protocol + "-apply");
    var busy = false;

    function update(command) {
        if (busy) return;
        busy = input.disabled = apply.disabled = true;
        var readable = false;
        var status = protocol + " status";
        var request = command ? postCmd(command) : Promise.resolve();
        request.catch(function(error) {
            toast(error.message, "err");
        }).then(function() {
            return postCmd(status, true);
        }).then(function(response) {
            var value = response.body.trim();
            var name = protocol.toUpperCase();
            if (value !== name + " on" && value !== name + " off")
                throw new Error(t("t_failed", {c: status}));
            input.checked = value === name + " on";
            readable = true;
        }).catch(function(error) {
            toast(error.message, "err");
        }).finally(function() {
            busy = false;
            input.disabled = !readable;
            apply.disabled = true;
        });
    }

    input.addEventListener("change", function() { apply.disabled = false; });
    apply.addEventListener("click", function() {
        update(protocol + (input.checked ? " on" : " off"));
    });
    $(protocol + "-refresh").addEventListener("click", function() { update(); });
    tabHooks[protocol] = {enter: function() { update(); }};
});

$("sy-syslog").addEventListener("change", function() {
    var cmds = [],
        el = this;
    if (el.checked) {
        var sip = $("sy-sysip").value.trim(),
            sp = $("sy-sysport").value.trim();
        if (sip && !okIp(sip)) {
            toast(t("sy_sysip_err"), "err");
            el.checked = false;
            return;
        }
        if (sp && !(+sp >= 1 && +sp <= 65535)) {
            toast(t("sy_sysport_err"), "err");
            el.checked = false;
            return;
        }
        if (sip) cmds.push("syslog ip " + sip);
        if (sp) cmds.push("syslog port " + sp);
        cmds.push("syslog on");
    } else cmds.push("syslog off");
    postCmds(cmds).catch(function() {});
});
$("sy-sesstmo").addEventListener("change", function() {
    var v = +this.value;
    if (!(v >= 1 && v <= 65535)) {
        toast(t("sy_sesstmo_err"), "err");
        sysLoad();
        return;
    }
    postCmd("session " + v).catch(function() {
        sysLoad()
    });
});
$("sy-pwapply").addEventListener("click", function() {
    var a = $("sy-pw1").value,
        b = $("sy-pw2").value,
        n = new Blob([a]).size;
    if (n < 1 || n > 20) {
        toast(t("sy_pw_len"), "err");
        return;
    }
    if (/\s/.test(a)) {
        toast(t("sy_pw_space"), "err");
        return;
    }
    if (a !== b) {
        toast(t("sy_pw_match"), "err");
        return;
    }
    confirmModal(t("sy_pw_q"), t("sy_pw_d"), function() {
        postCmd("passwd " + a).then(function() {
            $("sy-pw1").value = $("sy-pw2").value = "";
        }).catch(function() {});
    });
});
$("sy-send").addEventListener("click", sysConsole);
$("sy-cmd").addEventListener("keydown", function(e) {
    if (e.key === "Enter") sysConsole()
});

function sysConsole() {
    var c = $("sy-cmd").value.trim();
    if (!c) return;
    var out = $("sy-cout");
    api("/cmd", {
        method: "POST",
        body: c
    }).then(function(r) {
        var body = r.body.replace(/\s+$/, "");
        out.textContent += "> " + c + "\n";
        if (body) out.textContent += body + "\n";
        else out.textContent += (r.ok ? "OK" : "ERROR " + r.status) + "\n";
        if (out.textContent.length > 20000) out.textContent = out.textContent.slice(-16000);
        out.scrollTop = out.scrollHeight;
        if (r.ok && isConfCmd(c)) setDirty(true);
    }).catch(function(e) {
        out.textContent += "> " + c + "\n" + e + "\n"
    });
    $("sy-cmd").value = "";
}
$("sy-reboot").addEventListener("click", function() {
    confirmModal(t("sy_reboot_q"), S.dirty ? t("sy_reboot_d") : "", function() {
        api("/reset").catch(function() {});
        toast(t("sy_rebooting"), "ok");
    });
});

function cfgReload() {
    return getText("/config").then(function(x) {
        x = x.replace(/\0[\s\S]*$/, "");
        $("cfgedit").value = x;
        cfgBytes();
        cfgParseKnown(x);
    }).catch(function() {});
}

function cfgLongLine(v) {
    var ls = v.split("\n");
    for (var i = 0; i < ls.length; i++) {
        var n = new Blob([ls[i]]).size;
        if (n > 126) return {
            n: i + 1,
            m: n
        };
    }
    return null;
}

function cfgBytes() {
    var v = $("cfgedit").value,
        n = new Blob([v]).size;
    var el = $("cfgbytes");
    el.textContent = n + " / 4095 " + t("sy_bytes");
    el.style.color = (n > 4095 || cfgLongLine(v)) ? "var(--bad)" : "";
    return n;
}
$("cfgedit").addEventListener("input", cfgBytes);
$("cfgreload").addEventListener("click", cfgReload);
$("cfgwrite").addEventListener("click", function() {
    writeConfig($("cfgedit").value, t("cw_title"));
});
var ntpBase = null,
    ntpTimer = null;

function tzText(m) {
    var a = Math.abs(m);
    return (m < 0 ? "-" : "+") + String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0")
}

function ntpTick() {
    if (!ntpBase) return;
    var d = new Date(ntpBase.ms + (Date.now() - ntpBase.at));

    function p(n) {
        return String(n).padStart(2, "0")
    }
    $("sy-sync").textContent = t(ntpBase.manual ? "sy_manual_ago" : "sy_ago", {
        n: ntpBase.sync + Math.floor((Date.now() - ntpBase.at) / 60000)
    });
    $("sy-now").textContent = d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " +
        p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) + " UTC" + ntpBase.tz;
}

function ntpLoad() {
    return api("/cmd", {
        method: "POST",
        body: "ntp"
    }).then(function(r) {
        var m = r.body.match(/NTP (on|off), server (\S*), address ([\d.]+), interval (\d+) min, timezone ([+-]\d\d:\d\d), dst (\w+)/);
        if (!m) return;
        var x = r.body.match(/Time (\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d) UTC([+-]\d\d:\d\d)( DST)?, synchronised (\d+) min ago(, manual)?/);
        $("sy-ntpaddr").textContent = m[3] === "0.0.0.0" ? "-" : m[3];
        if (x) {
            ntpBase = {
                at: Date.now(),
                ms: Date.UTC(+x[1], +x[2] - 1, +x[3], +x[4], +x[5], +x[6]),
                tz: x[7] + (x[8] ? " DST" : ""),
                sync: +x[9],
                manual: Boolean(x[10])
            };
            ntpTick();
        } else {
            ntpBase = null;
            $("sy-now").textContent = t("sy_nosync");
            $("sy-sync").textContent = m[1] === "on" ? t("sy_waiting") : "-";
        }
        if ($("sy-ntpcard").dataset.dirty) return;
        $("sy-ntp").checked = m[1] === "on";
        $("sy-ntpsrv").value = m[2];
        $("sy-ntpint").value = m[4];
        $("sy-tz").value = m[5];
        $("sy-dst").value = m[6];
    }).catch(function() {});
}
[-720, -660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -120, -60, 0, 60, 120, 180, 210, 240, 270, 300, 330, 345,
    360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 720, 765, 780, 840
].forEach(function(z) {
    $("sy-tz").appendChild(h("option", {
        value: tzText(z),
        text: "UTC" + tzText(z)
    }));
});
["change", "input"].forEach(function(ev) {
    $("sy-ntpcard").addEventListener(ev, function() {
        this.dataset.dirty = "1"
    })
});
$("sy-ntpapply").addEventListener("click", function() {
    var srv = $("sy-ntpsrv").value.trim(),
        iv = $("sy-ntpint").value.trim();
    if (!/^[A-Za-z0-9.-]{1,47}$/.test(srv)) {
        toast(t("sy_ntp_err"), "err");
        return;
    }
    if (!(+iv >= 1 && +iv <= 1440)) {
        toast(t("sy_ntpint_err"), "err");
        return;
    }
    delete $("sy-ntpcard").dataset.dirty;
    postCmds(["ntp server " + srv, "ntp interval " + iv, "ntp timezone " + $("sy-tz").value, "ntp dst " + $("sy-dst").value,
        "ntp " + ($("sy-ntp").checked ? "on" : "off")
    ]).then(ntpLoad).catch(function() {});
});
$("sy-ntprefresh").addEventListener("click", ntpLoad);
$("sy-browser-sync").addEventListener("click", function() {
    var button = this;
    button.disabled = true;
    postCmd("time set " + Math.floor(Date.now() / 1000), true).then(function() {
        toast(t("sy_browser_synced"), "ok");
        return ntpLoad();
    }).catch(function(error) {
        toast(error.message, "err");
    }).finally(function() {
        button.disabled = false;
    });
});
tabHooks.system = {
    enter: function() {
        sysLoad();
        ntpLoad();
        clearInterval(ntpTimer);
        ntpTimer = setInterval(ntpTick, 1000)
    },
    leave: function() {
        clearInterval(ntpTimer)
    },
};

var CONF_OVERWRITE = [
    /^dhcpd\s+pool\b/, /^dhcpd\s+settings\b/,
    /^ip\b/, /^ip2\b/, /^gw\b/, /^netmask\b/, /^hostname\b/, /^mac\b/,
    /^syslog\s+ip\b/, /^syslog\s+port\b/, /^dns\s+server\b/, /^passwd\b/, /^session\b/,
    /^ntp\s+server\b/, /^ntp\s+interval\b/, /^ntp\s+timezone\b/, /^ntp\s+dst\b/,
    /^vlan\s+\d{1,4}\s+mgmt$/, /^vlan\s+\d{1,4}(?!\s+mgmt\b)/,
    /^pvid\s+\d{1,2}\b/,
    /^port\s+\d{1,2}(?!\s+(name|lldp)\b)/, /^port\s+\d{1,2}\s+name\b/,
    /^mirror\b/,
    /^lag\s+\d\b/, /^laghash\s+\d\b/, /^isolate\s+\d{1,2}\b/,
    /^stp\s+(prio|hello|maxage|fwd|txhold|version|pathcost|bpdu)\b/,
    /^stp\s+(port\s+\d{1,2}|lag\s+[1-4])\s+(edge|cost|prio|guard|filter|p2p)\b/,
    /^l2\s+static\s+\d{1,2}\b/, /^wol\s+schedule\s+[1-8]\b/, /^l2\s+aging\b/, /^(igmp|mld)\b/, /^mtu\s+\d{1,2}\b/, /^storm\s+\d{1,2}\s+(bcast|mcast|ucast|umcast)\b/,
    /^acl\s+\d{1,2}\b/, /^acl\s+(meter|field)\s+\d{1,2}\b/, /^acl\s+counter\s+\d{1,2}\s+(mode|width)\b/, /^acl\s+gpio\s+([0-3]|polarity)\b/, /^acl\s+default\b/, /^dhcp\s+snooping\s+trust\b/,
];
var CONF_TOGGLE = [/^(led (?:panel|ports))\s+(on|off)$/, /^(dhcpd|dhcp snooping)\s+(on|off)$/, /^(syslog)\s+(on|off)$/, /^(ntp)\s+(on|off)$/, /^(stp)\s+(on|off)$/, /^(lldp)\s+(on|off)$/, /^(stp\s+(port\s+\d{1,2}|lag\s+[1-4]))\s+(on|off)$/];

function mergeConf(base, texts) {
    var conf = base.slice();

    function drop(rx) {
        conf = conf.filter(function(c) {
            return !rx.test(c)
        })
    }
    texts.forEach(function(txt) {
        txt.split(/\r?\n/).forEach(function(line) {
            line = line.trim().replace(/\s+/g, " ");
            if (!line) return;
            var m;
            if ((m = line.match(/^l2 static (\d{1,2}) delete$/))) {
                drop(new RegExp("^l2 static " + m[1] + " "));
                return;
            }
            if ((m = line.match(/^wol schedule ([1-8]) delete$/))) {
                drop(new RegExp("^wol schedule " + m[1] + " "));
                return;
            }
            if ((m = line.match(/^vlan (?!1 )(\d{1,4}) d$/))) {
                drop(new RegExp("^vlan " + m[1] + "( |$)"));
                return;
            }
            if ((m = line.match(/^lag (\d) d$/))) {
                drop(new RegExp("^lag(hash)? " + m[1] + "( |$)"));
                return;
            }
            if ((m = line.match(/^eee (on|off)(?: (\d{1,2}))?(?: (?:100m|1g|2g5))?$/))) {
                if (m[2]) drop(new RegExp("^eee (on|off) " + m[2] + "\\b"));
                else drop(/^eee /);
                conf.push(line);
                return;
            }
            if ((m = line.match(/^lag (\d) lacp off$/))) {
                drop(new RegExp("^lag " + m[1] + " lacp( |$)"));
                return;
            }
            if (line === "mirror off") {
                drop(/^mirror /);
                return;
            }
            if ((m = line.match(/^(port \d{1,2} lldp) (permit|block)$/))) {
                drop(new RegExp("^" + m[1] + " (permit|block)$"));
                conf.push(line);
                return;
            }
            if (line === "ip dhcp") drop(/^(netmask|gw|dns server) /);
            if ((m = line.match(/^acl (\d{1,2}) off$/))) {
                var n = +m[1];
                do {
                    drop(new RegExp("^acl " + n + " "));
                    n++
                } while (conf.some(function(c) {
                    return c.indexOf("acl " + n + " and ") === 0
                }));
                return;
            }
            if (!isConfCmd(line)) return;
            if ((m = line.match(/^port (\d{1,2}) name$/))) {
                drop(new RegExp("^port " + m[1] + " name( |$)"));
                return;
            }
            if ((m = line.match(/^acl counter (\d{1,2}) /))) line = "acl counter " + ((+m[1]) & ~1) + line.slice(m[0].length - 1);
            if ((m = line.match(/^ingress (.+)$/))) {
                if (/^[tua]$/.test(m[1])) {
                    drop(/^ingress /);
                    conf.push(line);
                    return;
                }
                var ports = {},
                    order = [],
                    last = -1;
                conf.forEach(function(c, i) {
                    if (/^ingress [tua]$/.test(c)) last = i;
                });
                conf.forEach(function(c, i) {
                    var cm = c.match(/^ingress (.+)$/);
                    if (!cm || /^[tua]$/.test(cm[1]) || i < last) return;
                    cm[1].split(" ").forEach(function(tk) {
                        var n = tk.slice(0, -1);
                        if (!(n in ports)) order.push(n);
                        ports[n] = tk;
                    });
                });
                m[1].split(" ").forEach(function(tk) {
                    var n = tk.slice(0, -1);
                    if (!(n in ports)) order.push(n);
                    ports[n] = tk;
                });
                conf = conf.filter(function(c) {
                    var cm = c.match(/^ingress (.+)$/);
                    return !cm || /^[tua]$/.test(cm[1])
                });
                order.sort(function(a, b) {
                    return a - b
                });
                conf.push("ingress " + order.map(function(n) {
                    return ports[n]
                }).join(" "));
                return;
            }
            if ((m = line.match(/^bw (in|out) (\d{1,2}) (\S+)$/))) {
                var pre = "^bw " + m[1] + " " + m[2] + " ";
                if (m[1] === "out" || m[3] === "off") drop(new RegExp(pre));
                else if (m[3] === "drop" || m[3] === "fc") drop(new RegExp(pre + "(drop|fc)$"));
                else drop(new RegExp(pre + "(off|[0-9a-f]+)$"));
                conf.push(line);
                return;
            }
            for (var i = 0; i < CONF_TOGGLE.length; i++) {
                if ((m = line.match(CONF_TOGGLE[i]))) {
                    drop(new RegExp("^" + m[1] + " (on|off)$"));
                    break;
                }
            }
            var at = conf.length,
                mg = /^vlan \d{1,4} mgmt$/.test(line);
            for (var j = 0; j < CONF_OVERWRITE.length; j++) {
                var rx = CONF_OVERWRITE[j];
                if (rx.test(line)) {
                    var key = line.match(rx)[0];
                    conf = conf.filter(function(item, i) {
                        var hit = item === key || (mg && /^vlan \d{1,4} mgmt$/.test(item)) || (item.indexOf(key + " ") === 0 &&
                            !/\smgmt$/.test(item) && item.indexOf(key + " name ") !== 0 && item.indexOf(key + " lldp ") !== 0);
                        if (hit && i < at) at = i;
                        return !hit;
                    });
                    break;
                }
            }
            conf.splice(at, 0, line);
        });
    });
    var rules = conf.filter(function(c) {
            return /^acl \d{1,2} /.test(c)
        }).sort(function(a, b) {
            return a.split(" ")[1] - b.split(" ")[1]
        }),
        k = 0;
    var dhcpd = conf.filter(function(c) { return /^dhcpd (pool|settings|on|off)\b/.test(c); });
    dhcpd = dhcpd.filter(function(c) { return !/^dhcpd (on|off)$/.test(c); })
        .concat(dhcpd.filter(function(c) { return /^dhcpd (on|off)$/.test(c); }));
    return conf.filter(function(c) {
        return !/^dhcpd (pool|settings|on|off)\b/.test(c);
    }).map(function(c) {
        return /^acl \d{1,2} /.test(c) ? rules[k++] : c
    }).concat(dhcpd);
}

function writeConfig(txt, title, fromLog) {
    var info = h("p", {
            class: "small mut"
        }),
        warn = h("p", {
            class: "small"
        });
    var ed = h("textarea", {
        class: "cfg",
        spellcheck: "false",
        placeholder: t("cw_empty"),
        style: "min-height:45vh"
    });
    ed.value = txt.replace(/\r\n/g, "\n");
    var ok = h("button", {
        class: "ctl pri",
        text: t("sy_write"),
        onclick: function() {
            closeModal();
            doWriteConfig(cfgText(ed.value), fromLog)
        }
    });

    function refresh() {
        var v = cfgText(ed.value),
            bytes = new Blob([v]).size,
            long = cfgLongLine(v);
        var unknown = v.split("\n").filter(function(l) {
            return l.trim() && !isConfCmd(l.trim().replace(/\s+/g, " "))
        });
        info.textContent = t("cw_info", {
            n: bytes
        });
        ok.disabled = bytes > 4095 || !!long;
        warn.style.color = ok.disabled ? "var(--bad)" : "var(--warn)";
        warn.textContent = bytes > 4095 ? t("cw_toolarge") : long ? t("cw_longline", long) : (unknown.length ? t("cw_unknown") + unknown.join(" | ") : "");
    }
    ed.addEventListener("input", refresh);
    refresh();
    modal(title, h("div", null, [info, warn, ed]), [h("button", {
        class: "ctl",
        text: t("c_cancel"),
        onclick: closeModal
    }), ok]);
}

function cfgText(txt) {
    txt = txt.replace(/\r\n/g, "\n");
    return txt && txt.slice(-1) !== "\n" ? txt + "\n" : txt;
}

function doWriteConfig(txt, fromLog) {
    var form = new FormData();
    form.append("configuration", new Blob([txt], {
        type: "application/octet-stream"
    }), "config.txt");
    toast(t("cw_writing"));
    api("/config", {
        method: "POST",
        body: form
    }).then(function(r) {
        if (!r.ok) throw new Error(t("cw_failed", {
            n: r.status
        }));
        return getText("/config");
    }).then(function(back) {
        back = back.replace(/\0[\s\S]*$/, "").replace(/\r\n/g, "\n").trim();
        if (back !== txt.trim()) throw new Error(t("cw_verify_fail"));
        if (!fromLog) return false;
        return api("/cmd_log_clear").then(function() {
            return true
        }, function() {
            return true
        });
    }).then(function(cleared) {
        if (cleared) setDirty(false);
        $("cfgedit").value = txt;
        cfgBytes();
        cfgParseKnown(txt);
        toast(t("cw_saved"), "ok");
    }).catch(function(e) {
        toast(e.message || String(e), "err")
    });
}
function saveRunningConfig(mac) {
    toast(t("cw_collect"));
    Promise.all([
        getText("/config"),
        getText("/cmd_log"),
    ]).then(function(r) {
        var cur = r[0].replace(/\0[\s\S]*$/, "").split(/\r?\n/).map(function(l) {
            return l.trim().replace(/\s+/g, " ")
        }).filter(Boolean);
        var merged = mergeConf(cur, [r[1].replace(/\0[\s\S]*$/, "")]);
        if (mac === "") merged = merged.filter(function(line) { return !/^mac\b/.test(line); });
        else if (mac) merged = mergeConf(merged, ["mac " + mac]);
        writeConfig(merged.join("\n"), t("cw_save_title"), true);
    }).catch(function(e) {
        toast(e.message || String(e), "err")
    });
}
$("saveBtn").addEventListener("click", function() { saveRunningConfig(); });

var fwBuf = null,
    fwOther = false;
// Every image carries its machine name as a NUL-terminated string, the same
// one the running switch reports as hw_ver: an image without it was built
// for another board (SFP, LED and button pins differ between machines).
function fwForThisSwitch(u) {
    var name = S.info.hw_ver;
    if (!name) return true;
    var n = [];
    for (var i = 0; i < name.length; i++) n.push(name.charCodeAt(i) & 0xff);
    n.push(0);
    outer: for (var p = 0; p <= u.length - n.length; p++) {
        for (var k = 0; k < n.length; k++)
            if (u[p + k] !== n[k]) continue outer;
        return true;
    }
    return false;
}
$("fwfile").addEventListener("change", function() {
    var f = this.files[0];
    fwBuf = null;
    fwOther = false;
    $("fwup").disabled = true;
    $("fwinfo").textContent = "";
    if (!f) return;
    var info = $("fwinfo");
    info.textContent = t("fw_checking", {
        f: f.name,
        n: f.size
    });
    f.arrayBuffer().then(function(buf) {
        var u = new Uint8Array(buf),
            msg = null;
        if (u.length !== 524288) msg = t("fw_size_err", {
            n: u.length
        });
        else if (u[0] !== 0x00 || u[1] !== 0x40 || u[2] !== 0x02) msg = t("fw_magic_err");
        else {
            var crc = 0;
            for (var i = 0; i < u.length; i++) {
                crc ^= u[i];
                for (var b = 0; b < 8; b++) crc = (crc & 1) ? ((crc >>> 1) ^ 0xA001) : (crc >>> 1);
            }
            if (crc !== 0xB001) msg = t("fw_crc_err");
        }
        if (msg) {
            info.innerHTML = '<span style="color:var(--bad)">\u2715 ' + esc(msg) + "</span>";
            return;
        }
        fwBuf = f;
        fwOther = !fwForThisSwitch(u);
        info.innerHTML = '<span style="color:var(--ok)">\u2713 ' + esc(t("fw_valid")) + "</span>" +
            (fwOther ? '<br><span style="color:var(--warn)">\u26a0 ' + esc(t("fw_other", {
                m: S.info.hw_ver
            })) + "</span>" : "");
        $("fwup").disabled = false;
    });
});
$("fwup").addEventListener("click", function() {
    if (!fwBuf) return;
    confirmModal(t("fw_q"), (fwOther ? t("fw_other", {
        m: S.info.hw_ver
    }) + " " : "") + t("fw_d"), function() {
        var form = new FormData();
        form.append("uploadedfile", fwBuf, fwBuf.name);
        var xhr = new XMLHttpRequest();
        var prog = $("fwprog"),
            st = $("fwstat");
        var sent = false,
            settled = false,
            t0 = Date.now(),
            pct = 0;
        prog.style.display = "";
        prog.value = 0;
        $("fwup").disabled = true;

        function settle(fn) {
            if (settled) return;
            settled = true;
            clearInterval(tick);
            prog.style.display = "none";
            fn();
        }
        var tick = setInterval(function() {
            var s = Math.round((Date.now() - t0) / 1000);
            st.textContent = sent ? t("fw_finishing", {
                s: s
            }) : t("fw_uploading", {
                p: pct,
                s: s
            });
        }, 500);
        st.textContent = t("fw_uploading", {
            p: 0,
            s: 0
        });
        xhr.upload.onprogress = function(e) {
            if (e.lengthComputable) {
                pct = Math.round(100 * e.loaded / e.total);
                prog.value = pct;
            }
        };
        xhr.upload.onload = function() {
            sent = true;
            prog.removeAttribute("value");
        };
        xhr.onload = function() {
            settle(function() {
                if (xhr.status === 200) {
                    st.textContent = t("fw_verified");
                    fwSettle(st, true);
                } else {
                    var why = (xhr.responseText || "").trim().split("\n")[0];
                    st.textContent = "\u2715 " + t("fw_rejected") + " (HTTP " + xhr.status + (why ? ": " + why : "") + ")";
                    $("fwup").disabled = false;
                }
            })
        };
        xhr.onerror = function() {
            settle(function() {
                if (!sent) {
                    st.textContent = t("fw_lost");
                    $("fwup").disabled = false;
                    return;
                }
                fwSettle(st, false);
            })
        };
        xhr.open("POST", "/upload");
        xhr.send(form);
    });
});
/* knownGood: the firmware answered 200, so an early reply only means the
 * reset is still pending. Without a verdict an early reply means no reboot
 * happened, i.e. the image was rejected. Raw fetch: a 401 from the fresh
 * boot still counts as "the switch is back". */
function fwSettle(st, knownGood) {
    var waited = 3,
        down = false;

    function probe() {
        var ctl = ("AbortController" in window) ? new AbortController() : null;
        var to = setTimeout(function() {
            if (ctl) ctl.abort()
        }, 2500);
        fetch("/information.json", {
            signal: ctl ? ctl.signal : undefined,
            cache: "no-store"
        }).then(function() {
            clearTimeout(to);
            if (!down && waited <= 9) {
                if (!knownGood) {
                    st.textContent = "\u2715 " + t("fw_noreboot");
                    $("fwup").disabled = false;
                    return;
                }
                waited += 3;
                setTimeout(probe, 3000);
                return;
            }
            st.textContent = t("fw_applied") + " \u2713";
            modal(t("fw_done_t"), h("p", {
                    text: t("fw_done")
                }),
                [h("button", {
                    class: "ctl pri",
                    text: t("fw_login"),
                    onclick: function() {
                        location.href = "/login.html"
                    }
                })]);
        }, function() {
            clearTimeout(to);
            down = true;
            waited += 3;
            st.textContent = t("fw_rebooting");
            if (waited > 150) {
                st.textContent = t("fw_timeout");
                $("fwup").disabled = false;
                return;
            }
            setTimeout(probe, 3000);
        });
    }
    setTimeout(probe, 3000);
}
function fwCheck() {
    if(!S.info.flash_size.trim().match(/^\d+\s*MB$/i)) {
        $("fwinfo").innerHTML = '<span style="color:var(--bad)">\u2715 ' + t("fw_toosmall") + "</span>";
        $("fwfile").disabled = true;
    }
}
tabHooks.fw = {
    enter: function() {
        pollInfo().then(fwCheck).catch(function() {});
    },
};
function wolTarget(macInput, vlanInput) {
    var mac = macInput.value.trim().toLowerCase();
    var vlan = vlanInput.value;
    if (!/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/.test(mac)) {
        toast(t("wol_mac_err"), "err");
        return;
    }
    mac = mac.replace(/-/g, ":");
    if ((parseInt(mac.slice(0, 2), 16) & 1) || mac === "00:00:00:00:00:00") {
        toast(t("wol_unicast_err"), "err");
        return;
    }
    if (vlanInput.validity.badInput || (vlan !== "" &&
        (!/^\d{1,4}$/.test(vlan) || +vlan > 4094))) {
        toast(t("wol_vlan_err"), "err");
        return;
    }
    return {mac: mac, vlan: vlan === "" ? "auto" : String(+vlan)};
}

function wolSend(macInput, vlanInput) {
    var target = wolTarget(macInput, vlanInput);
    if (!target) return;
    var cmd = "wol " + target.mac;
    if (target.vlan !== "auto") cmd += " " + target.vlan;
    return postCmd(cmd, true).then(function() {
        toast(t("wol_sent"), "ok");
    }).catch(function(error) {
        toast(error.message, "err");
    });
}

function wolSendManual() {
    wolSend($("wolmac"), $("wolvlan"));
}

$("wolsend").addEventListener("click", wolSendManual);
$("wolmac").addEventListener("keydown", function(e) {
    if (e.key === "Enter") wolSendManual();
});
$("wolvlan").addEventListener("keydown", function(e) {
    if (e.key === "Enter") wolSendManual();
});

var wolRows = $("wol-hosts").tBodies[0];
var wolHostLimit = 8;
var wolHostsLoaded = false;
var wolHostsLoading = false;

function wolAddRow(slot, host) {
    var row = wolRows.insertRow();
    row.dataset.slot = slot;
    var name = h("input", {class: "in", maxlength: "31", "aria-label": t("c_name")});
    var mac = h("input", {class: "in mono", maxlength: "17", spellcheck: "false",
        placeholder: "aa:bb:cc:dd:ee:ff", "aria-label": t("wol_mac")});
    var time = h("input", {class: "in", type: "time", "aria-label": t("wol_daily")});
    var vlan = h("input", {class: "in sm", type: "number", min: "0", max: "4094",
        placeholder: t("wol_vlan_p"), "aria-label": t("wol_vlan")});
    var saved = Boolean(host);
    if (saved) {
        name.value = host.name;
        mac.value = host.mac;
        time.value = host.time;
        vlan.value = host.vlan;
    }
    [name, mac, time, vlan].forEach(function(input) {
        row.insertCell().appendChild(input);
    });
    var apply = h("button", {class: "ctl", text: t("c_apply")});
    var remove = h("button", {class: "ctl", text: t("c_delete")});
    var wake = h("button", {class: "ctl pri", text: t("wol_wake")});
    row.insertCell().appendChild(h("div", {style: "display:flex;gap:8px"}, [apply, remove, wake]));
    function change(cmd, done) {
        apply.disabled = remove.disabled = true;
        postCmd(cmd).then(done).catch(function(error) {
            toast(error.message, "err");
        }).finally(function() {
            apply.disabled = remove.disabled = false;
        });
    }
    apply.addEventListener("click", function() {
        var target = wolTarget(mac, vlan);
        if (!target) return;
        var bytes = new TextEncoder().encode(name.value.trim());
        if (!bytes.length || bytes.length > 31) {
            toast(t("wol_name_err"), "err");
            return;
        }
        if (!time.reportValidity()) return;
        var parts = time.value.split(":");
        var minute = time.value ? +parts[0] * 60 + +parts[1] : "off";
        var hex = Array.from(bytes, function(byte) { return byte.toString(16).padStart(2, "0"); }).join("");
        change("wol schedule " + slot + " " + minute + " " + target.mac + " " + target.vlan + " " + hex, function() {
            saved = true;
        });
    });
    remove.addEventListener("click", function() {
        function removeRow() {
            row.remove();
            $("wol-add").disabled = false;
        }
        if (saved) change("wol schedule " + slot + " delete", removeRow);
        else removeRow();
    });
    wake.addEventListener("click", function() { wolSend(mac, vlan); });
    $("wol-add").disabled = wolRows.rows.length >= wolHostLimit;
    if (!host) name.focus();
}

$("wol-add").addEventListener("click", function() {
    var slots = Array.from(wolRows.rows, function(row) { return +row.dataset.slot; });
    for (var slot = 1; slot <= wolHostLimit; slot++) {
        if (slots.indexOf(slot) < 0) {
            wolAddRow(slot);
            return;
        }
    }
});

tabHooks.wol = {
    enter: function() {
        if (wolHostsLoaded || wolHostsLoading) return;
        wolHostsLoading = true;
        postCmd("wol schedule", true).then(function(r) {
            if (!/^Wake-on-LAN schedules$/m.test(r.body)) throw new Error(t("wol_load_err"));
            $("wol-status").textContent = "";
            $("wol-add").disabled = false;
            r.body.split("\n").forEach(function(line) {
                var m = line.match(/^wol schedule (\d+) (off|\d+) ([\da-f:]+) (auto|\d+) ([\da-f]+)$/i);
                if (!m) return;
                var bytes = Uint8Array.from(m[5].match(/../g), function(byte) { return parseInt(byte, 16); });
                var time = m[2] === "off" ? "" :
                    String(Math.floor(+m[2] / 60)).padStart(2, "0") + ":" + String(+m[2] % 60).padStart(2, "0");
                wolAddRow(+m[1], {name: new TextDecoder().decode(bytes), time: time, mac: m[3], vlan: m[4] === "auto" ? "" : m[4]});
            });
            wolHostsLoaded = true;
        }).catch(function() {
            $("wol-status").textContent = t("wol_load_err");
        }).finally(function() {
            wolHostsLoading = false;
        });
    }
};

var pingTimer, pingGeneration = 0, pingActive = false, pingRequest = false;
var pingLabels = ["ping_idle", "ping_resolving", "ping_running", "ping_done",
    "ping_stopped", "ping_dns_failed", "ping_unreachable"];

function pingButtons() {
    $("ping-start").disabled = pingActive || pingRequest;
    $("ping-stop").disabled = !pingActive || pingRequest;
}

function pingRefresh() {
    clearTimeout(pingTimer);
    var generation = ++pingGeneration;
    getJSON("/ping.json").then(function(result) {
        if (generation !== pingGeneration) return;
        pingActive = result.status === 1 || result.status === 2;
        $("ping-status").textContent = t(pingLabels[result.status]);
        $("ping-sent").textContent = result.sent;
        $("ping-received").textContent = result.received;
        var settled = result.received + result.lost;
        $("ping-loss").textContent = (settled ? Math.round(100 * result.lost / settled) : 0) + "%";
        ["min", "max", "avg"].forEach(function(key) {
            $("ping-" + key).textContent = result.received ? result[key] + " ms" : "—";
        });
        pingButtons();
        if (pingActive) pingTimer = setTimeout(pingRefresh, 1000);
    }).catch(function() {
        if (generation !== pingGeneration) return;
        $("ping-status").textContent = t("ping_read_failed");
        pingTimer = setTimeout(pingRefresh, 2000);
    });
}

function pingCommand(cmd) {
    if (pingRequest) return;
    clearTimeout(pingTimer);
    ++pingGeneration;
    pingRequest = true;
    pingButtons();
    postCmd(cmd, true).catch(function(error) {
        toast(error.message, "err");
    }).then(function() {
        pingRequest = false;
        pingButtons();
        if (curTab === "ping") pingRefresh();
    });
}

$("ping-form").addEventListener("submit", function(event) {
    event.preventDefault();
    var target = $("ping-target").value.trim();
    var type = $("ping-type").value;
    var count = $("ping-count").valueAsNumber;
    var valid = type === "ip" ?
        /^\d{1,3}(?:\.\d{1,3}){3}$/.test(target) &&
            target.split(".").every(function(part) { return Number(part) <= 255; }) :
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.?$/i.test(target);
    if (!valid || target.length > 47) {
        toast(t("ping_invalid"), "err");
        return;
    }
    if (!pingActive && Number.isInteger(count) && count >= 1 && count <= 65535)
        pingCommand("ping " + type + " " + target + " " + count);
});

$("ping-stop").addEventListener("click", function() { pingCommand("ping stop"); });
tabHooks.ping = {
    enter: pingRefresh,
    leave: function() {
        clearTimeout(pingTimer);
        ++pingGeneration;
    }
};

var cableTimer, cableGeneration = 0, cableRequest = false;
var cableLabels = ["cable_unknown", "cable_ok", "cable_open", "cable_short", "cable_cross", "cable_mismatch"];

function cableRefresh() {
    clearTimeout(cableTimer);
    var generation = ++cableGeneration;
    getJSON("/cabletest.json").then(function(result) {
        if (generation !== cableGeneration) return;
        var select = $("cable-port"), selected = Number(select.value);
        var running = result.state === "running";
        select.replaceChildren();
        result.supported.slice().sort(function(a, b) { return a - b; }).forEach(function(port) {
            select.appendChild(h("option", {value: port, text: String(port)}));
        });
        if (result.supported.includes(selected)) select.value = selected;
        else if (result.supported.includes(result.port)) select.value = result.port;
        select.disabled = $("cable-start").disabled = running || cableRequest || !result.supported.length;
        $("cable-status").textContent = t(result.supported.length ? "cable_" + result.state : "cable_no_ports",
            {port: result.port});
        $("cable-results").hidden = result.state !== "done";
        $("cable-pairs").replaceChildren();
        result.pairs.forEach(function(pair, i) {
            $("cable-pairs").appendChild(h("tr", null, [
                h("th", {scope: "row", text: String.fromCharCode(65 + i)}),
                h("td", {text: t(cableLabels[pair.status] || "cable_unknown")}),
                h("td", {text: pair.distance_dm === null ? "—" : (pair.distance_dm / 10).toFixed(1) + " m"})
            ]));
        });
        if (running) cableTimer = setTimeout(cableRefresh, 750);
    }).catch(function() {
        if (generation !== cableGeneration) return;
        $("cable-status").textContent = t("cable_read_error");
        $("cable-port").disabled = $("cable-start").disabled = true;
        $("cable-results").hidden = true;
        cableTimer = setTimeout(cableRefresh, 2000);
    });
}

$("cable-start").addEventListener("click", function() {
    var port = Number($("cable-port").value);
    if (!Number.isInteger(port) || port < 1 || cableRequest) return;
    confirmModal(t("nav_cabletest"), t("cable_confirm"), function() {
        cableRequest = true;
        clearTimeout(cableTimer);
        ++cableGeneration;
        $("cable-port").disabled = $("cable-start").disabled = true;
        $("cable-results").hidden = true;
        $("cable-status").textContent = t("cable_running", {port: port});
        postCmd("port " + port + " cabletest", true).catch(function(error) {
            toast(error.message, "err");
        }).then(function() {
            cableRequest = false;
            if (curTab === "cabletest") cableRefresh();
        });
    });
});
tabHooks.cabletest = {
    enter: cableRefresh,
    leave: function() {
        clearTimeout(cableTimer);
        ++cableGeneration;
    }
};

function loadSfpPage() {
    var refresh = $("sfp-refresh");
    refresh.disabled = true;
    return import("/sfp.js").then(function(page) {
        if (curTab === "sfp") return page.refresh();
    }).catch(function() {
        if (curTab === "sfp") $("sfp-status").textContent = t("t_failed", {c: t("nav_sfp")});
    }).finally(function() {
        refresh.disabled = false;
    });
}
$("sfp-refresh").addEventListener("click", loadSfpPage);
tabHooks.sfp = {enter: loadSfpPage};

tabHooks.led = {enter: function() {
    import("/led.js").then(function(page) {
        if (curTab === "led") page.refresh();
    }).catch(function() { toast(t("t_failed", {c: t("nav_led")}), "err"); });
}};

window.addEventListener("hashchange", function() {
    var id = location.hash.slice(1);
    if (TABS.some(function(tb) {
            return tb.id === id
        }) && id !== curTab) showTab(id);
});
(function() {
    var id = location.hash.slice(1);
    if (!TABS.some(function(tb) {
            return tb.id === id
        })) id = "dash";
    if (id !== "dash") pollInfo().catch(function() {});
    showTab(id);
    getText("/cmd_log").then(function(x) {
        x = x.replace(/\0[\s\S]*$/, "").trim();
        if (x && x.split(/\r?\n/).some(function(l) {
                return isConfCmd(l.trim())
            })) setDirty(true);
    }).catch(function() {});
})();
