# SHOTS — any screens of the real game in one picture. Starts its own server.
#
#   python3 tools/shot.py menu-play rooms-dest pause            -> /tmp/shots.png, a labelled sheet
#   python3 tools/shot.py menu-play lang=uk size=640x360 out=/tmp/x.png
#   python3 tools/shot.py "js:U.goMenu('friends')"              any state, with the audit's modules
#   python3 tools/shot.py list                                  the named screens
#   css=/tmp/try.css                                            restyle without touching the code (mockups)
#
# The names are the screens audit-screens.py checks (STATES there): add a new screen once, to both.
import asyncio, importlib.util, json, os, socket, subprocess, sys, time
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("audit", os.path.join(here, "audit-screens.py")); A = importlib.util.module_from_spec(spec)
opts = dict(a.split("=", 1) for a in sys.argv[1:] if a.split("=", 1)[0] in ("lang", "size", "out", "css"))
names = [a for a in sys.argv[1:] if a.split("=", 1)[0] not in ("lang", "size", "out", "css")]
sys.argv = sys.argv[:1]; spec.loader.exec_module(A)
if not names or names == ["list"]: print(" ".join(A.STATES)); sys.exit()
bad = [n for n in names if n not in A.STATES and not n.startswith("js:")]
if bad: sys.exit(f"no screen called {', '.join(bad)}; there are: {' '.join(A.STATES)}")
w, h = map(int, opts.get("size", "844x390").split("x")); out = opts.get("out", "/tmp/shots.png")
async def main(url):
    from playwright.async_api import async_playwright
    from PIL import Image, ImageDraw
    import io
    pics = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
        for n in names:                                            # a fresh page each, so no screen depends on the last
            pg = await b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
            errors = []; pg.on("pageerror", lambda e: errors.append(str(e)[:200]))
            save = {"lang": opts.get("lang", "en"), "done": {f"d{i}": {"presses": 12, "ticks": 99} for i in range(1, 6)}}
            await pg.add_init_script(f"localStorage.setItem('topTop.v1', {json.dumps(json.dumps(save))})")
            await pg.goto(url); await pg.wait_for_timeout(900)
            if "css" in opts: await pg.add_style_tag(path=opts["css"])
            try: await pg.evaluate(f"async () => {{ {A.IMPORTS} G.S.paid=null; MT.leaveMatch(); {A.STATES.get(n) or n[3:]}; }}")
            except Exception as e: errors.append(str(e)[:200])
            await pg.wait_for_timeout(500)
            pics.append((n, Image.open(io.BytesIO(await pg.screenshot())).convert("RGB")))
            for e in errors: print(f"[{n}] {e}")
            await pg.close()
        await b.close()
    cols = 1 if len(pics) == 1 else 2; pw = 1688 if cols == 1 else 1000; ph = pw * h // w
    sheet = Image.new("RGB", (cols * pw + (cols - 1) * 12, -(-len(pics) // cols) * (ph + 34)), "#30343c"); d = ImageDraw.Draw(sheet)
    for i, (n, im) in enumerate(pics):
        x, y = i % cols * (pw + 12), i // cols * (ph + 34)
        d.text((x + 8, y + 8), n[:80], fill="white", font_size=18); sheet.paste(im.resize((pw, ph)), (x, y + 32))
    sheet.save(out); print(out, "x".join(map(str, sheet.size)))
s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
srv = subprocess.Popen(["npx", "vite", "--port", str(port), "--strictPort"], cwd=os.path.dirname(here), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
try:
    for _ in range(60):
        try: socket.create_connection(("localhost", port), 0.5).close(); break
        except OSError: time.sleep(0.25)
    asyncio.run(main(f"http://localhost:{port}/"))
finally:
    import signal; os.killpg(srv.pid, signal.SIGTERM)
