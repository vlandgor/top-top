# FRAME COST — how long one frame takes to draw, scene by scene, and pictures of fixed moments
# to compare before and after a change to the drawing.
#
#   python3 tools/bench.py                      ms per frame for every scene (needs npm run dev)
#   python3 tools/bench.py shots /tmp/before    also saves each scene's fixed moments as PNGs
#   python3 tools/bench.py diff /tmp/a /tmp/b   compares two such folders
#
# URL=http://localhost:5174 for another server; CHROME=/path for another browser. The numbers are
# for comparing two versions on one machine; a phone is several times slower.
import asyncio, base64, os, sys
URL = os.environ.get("URL", "http://localhost:5173/")
LEVEL = "const d=L.levelsOf('%s')[%d]; U.play(d);"
SCENES = {
    "destination": LEVEL % ("destination", 25), "collect": LEVEL % ("collect", 25), "sequence": LEVEL % ("sequence", 25),
    "survival": LEVEL % ("survival", 29), "waves": LEVEL % ("waves", 25), "endless": "U.playEndless(true);",
    "dungeon": "G.startWing(W.WINGS[0], true); U.show(null);",
    "room4": "R.joinTeam('a','A','hard');R.joinTeam('b','B','hard');R.joinTeam('c','C','hard'); R.startRoom(RM.roomsOf('survival')[8]); MT.M.phase='play'; MT.M.phaseAt=-9;",
}
RUN = """async ([scene, shots]) => {
  const U=await import('/src/ui/menus.ts'),R=await import('/src/ui/room.ts'),L=await import('/src/levels/levels.ts'),RM=await import('/src/levels/rooms.ts'),
    G=await import('/src/game/session.ts'),MT=await import('/src/game/match.ts'),W=await import('/src/levels/wings/index.ts').catch(()=>import('/src/levels/wings/wing1.ts')),
    D=await import('/src/render/draw.ts');
  (await import('/src/storage/save.ts')).save.unlockAll = true; (await import('/src/storage/wallet.ts')).setUnlockAll?.(true);
  window.requestAnimationFrame = () => 0;                      // the bench drives the frames
  await new Promise(r => setTimeout(r, 60));
  await eval('(async()=>{' + scene + '})()');
  const cv = document.getElementById('cv'), c = cv.getContext('2d'), pics = [];
  const team = MT.M.active, run = team ? MT.M.room : G.S.run, set = i => { run.tick = i >> 3; run.status = 'play'; G.S.screen='play';
    if (team) { MT.M.now = 5 + i / 64; MT.M.acc = (i & 7) / 8 * G.TICK_MS; } else { G.S.now = 5 + i / 64; G.S.acc = (i & 7) / 8 * G.TICK_MS; } };
  const flush = () => c.getImageData(0, 0, 1, 1);
  for (let i = 0; i < 60; i++) { set(i); D.draw(); } flush();
  const N = 400, t0 = performance.now(); let js = 0;
  for (let i = 0; i < N; i++) { set(i * 2); const t = performance.now(); D.draw(); js += performance.now() - t; flush(); }
  const ms = (performance.now() - t0) / N;
  if (shots) for (const i of [3, 60, 141, 262, 395, 530, 777]) { set(i); for (let k = 0; k < 30; k++) D.draw(); pics.push(cv.toDataURL('image/png').split(',')[1]); }
  return { ms, js: js / N, pics };
}"""
async def main(out):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
        for name, js in SCENES.items():
            pg = await b.new_page(viewport={"width": 844, "height": 390}, device_scale_factor=2)
            await pg.add_init_script("localStorage.setItem('topTop.v1', JSON.stringify({lang:'en',intro:true,done:{d1:{presses:1,ticks:1}}}))")
            await pg.goto(URL); await pg.wait_for_timeout(700)
            r = await pg.evaluate(RUN, [js, bool(out)])
            print(f"{name:12} {r['ms']:6.2f} ms a frame  ({r['js']:.2f} ms of it script)")
            for i, x in enumerate(r["pics"]): open(f"{out}/{name}-{i}.png", "wb").write(base64.b64decode(x))
            await pg.close()
        await b.close()
def diff(a, b):
    from PIL import Image, ImageChops
    for f in sorted(os.listdir(a)):
        d = ImageChops.difference(Image.open(f"{a}/{f}").convert("RGB"), Image.open(f"{b}/{f}").convert("RGB"))
        h = d.convert("L").histogram(); n = sum(h)
        print(f"{f:20} largest difference {max(i for i, v in enumerate(h) if v):3} of 255, pixels off by more than 8: {100 * sum(h[9:]) / n:.3f}%")
if len(sys.argv) > 3 and sys.argv[1] == "diff": diff(sys.argv[2], sys.argv[3])
else:
    d = sys.argv[2] if len(sys.argv) > 2 else None
    if d: os.makedirs(d, exist_ok=True)
    asyncio.run(main(d))
