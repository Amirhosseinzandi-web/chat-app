import net from "net";

const probePort = (port) =>
    new Promise((resolve) => {
        const s = net.connect(port, "smtp.gmail.com");
        const done = (result) => { try { s.destroy(); } catch { /* noop */ } resolve(result); };
        s.setTimeout(10000);
        s.on("timeout", () => done("timeout-blocked"));
        s.on("connect", () => done("open"));
        s.on("error", (e) => done("err:" + e.code));
    });

export const smtpProbe = async (req, res) => {
    const started = Date.now();
    const results = await Promise.all([
        probePort(465).then((r) => ({ port: 465, result: r })),
        probePort(587).then((r) => ({ port: 587, result: r })),
    ]);
    res.json({
        host: "smtp.gmail.com",
        results,
        elapsedMs: Date.now() - started,
        note: "temporary diagnostic - remove after diagnosis",
    });
};