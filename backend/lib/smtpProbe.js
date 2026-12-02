import net from "net";
import dns from "dns";

const resolveIPv4 = (name) =>
    new Promise((resolve, reject) => {
        dns.resolve4(name, (err, addrs) => (err ? reject(err) : resolve(addrs)));
    });

const probePort = (port) =>
    new Promise((resolve) => {
        const t0 = Date.now();
        const done = (result) => resolve({ port, result, ms: Date.now() - t0 });
        resolveIPv4("smtp.gmail.com")
            .then((addrs) => {
                const s = net.connect({ host: addrs[0], port, family: 4, servername: "smtp.gmail.com" });
                const finish = (r) => { try { s.destroy(); } catch { /* noop */ } done(r); };
                s.setTimeout(12000);
                s.on("timeout", () => finish("timeout-blocked"));
                s.on("connect", () => finish("open:" + addrs[0]));
                s.on("error", (e) => finish("err:" + e.code));
            })
            .catch((e) => done("dns-err:" + e.code));
    });

export const smtpProbe = async (req, res) => {
    const started = Date.now();
    const results = await Promise.all([probePort(465), probePort(587)]);
    res.json({ host: "smtp.gmail.com", family: 4, results, elapsedMs: Date.now() - started });
};