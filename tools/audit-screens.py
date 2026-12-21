# SCREEN AUDIT — checks that nothing on any screen is cut off or off-screen, at seven landscape
# phone and tablet sizes and in every language. It drives the game through its own functions
# (so it needs the dev server, which serves the modules: npm run dev -- --port 5173), and
# reports text that is cut ("…" or hidden overflow), cut by a box that hides overflow, or
# outside the screen, unless a scrolling panel can reach it. No output means all clear.
#
#   python3 tools/audit-screens.py                  every language
#   python3 tools/audit-screens.py shots en,uk      also screenshots of each problem, in /tmp
#
# Needs Python Playwright and Chrome (CHROME=/path/to/chrome if it isn't /usr/bin/google-chrome).
import asyncio, json, os, sys
from playwright.async_api import async_playwright
SIZES = [(568,320),(640,360),(740,360),(844,390),(932,430),(1024,600),(1280,800)]
LANGS = sys.argv[2].split(",") if len(sys.argv) > 2 else ["en","uk","fr","es","de"]
SHOTS = len(sys.argv) > 1 and sys.argv[1] == "shots"
IMPORTS = """const U=await import('/src/ui/menus.ts'),R=await import('/src/ui/room.ts'),L=await import('/src/levels/levels.ts'),
RM=await import('/src/levels/rooms.ts'),G=await import('/src/game/session.ts'),MT=await import('/src/game/match.ts'),H=await import('/src/ui/howto.ts'),
D=await import('/src/ui/dungeon.ts'),RS=await import('/src/ui/rooms.ts'),N=await import('/src/net/party.ts'),FR=await import('/src/net/friends.ts'),A=await import('/src/net/account.ts'),IN=await import('/src/ui/intro.ts');"""
# First Steps (ui/intro.ts): one of its rooms, and its tip as someone stuck sees it
INTRO = "IN.startIntro(true); { const f=(await import('/src/levels/wings/first.ts')).FIRST, w=G.S.wing; w.st.room=f.rooms[%s].id; G.S.wing=w; const s=JSON.parse(JSON.stringify(w.st)); (await import('/src/storage/save.ts')).save.wings={first:s}; IN.startIntro(); }"
TIP = "; G.S.run.tick+=100; IN.tickIntro(); G.S.run.tick+=100; IN.tickIntro()"
FR_SETUP = """await (await import('/src/net/backend.ts')).openBackend(); A.A.profile={id:'me',name:'Vlad',code:'K7P4QX'}; A.A.status='online';
  const d=(h)=>new Date(Date.now()-h*3600e3).toISOString();
  FR.F.list=[{id:'r1',name:'Maximilian-Long',kind:'incoming',since:d(1),lastSeen:d(1)},{id:'p1',name:'Dad',kind:'friend',since:d(600),lastSeen:d(0)},
    {id:'p2',name:'Oksana',kind:'friend',since:d(900),lastSeen:d(0)},{id:'p3',name:'Dmytro',kind:'friend',since:d(300),lastSeen:d(26)},{id:'o1',name:'Orbit',kind:'outgoing',since:d(3),lastSeen:d(3)}];
  FR.F.online=new Map([['p1',{a:'menus'}],['p2',{a:'room',m:'collect',r:7,p:'x',l:'p2',g:3,c:[9,6,6,2,0]}]]); FR.F.loaded=true;
  (await import('/src/storage/save.ts')).save.together={p2:{played:140,cleared:110,bosses:12}};"""
STATES = {
 "menu-play": "U.goMenu('play')",
 "menu-boots": "U.goMenu('boots')",
 "boots-locked": "U.goMenu('boots'); document.querySelector('#skinGrid .bk[data-id=galaxy]').click()",
 "boots-pack": "U.goMenu('boots'); document.querySelector('#skinGrid .bk[data-id=heatwave]').click()",
 "boots-streak": "U.goMenu('boots'); document.querySelector('#skinGrid .bk[data-id=camo]').click()",
 "boots-filter": "U.goMenu('boots'); document.querySelectorAll('#bkChips button')[2].click()",
 "boots-new": "(await import('/src/storage/save.ts')).save.skinsSeen=['classic']; (await import('/src/ui/skins.ts')).checkNewBoots()",
 "boots-close": "(await import('/src/storage/save.ts')).save.skinsSeen=(await import('/src/render/skins.ts')).SKINS.map(s=>s.id); document.getElementById('umLater').click()",
 "menu-friends": "U.goMenu('friends')",
 **{f"settings-{i}": f"U.goMenu('settings'); document.querySelectorAll('.ssec')[{i}]?.click()" for i in range(7)},
 "howto": "H.openHowTo()",
 "friends-list": FR_SETUP + "U.goMenu('friends')",
 "friends-requests": FR_SETUP + "U.goMenu('friends'); document.querySelector('#frTabs [data-tab=requests]').click()",
 "friends-card": FR_SETUP + "U.goMenu('friends'); document.querySelector('#frTabs [data-tab=friends]').click(); document.querySelector('.fr.tap[data-id=p2]')?.click()",
 "friends-add": FR_SETUP + "U.goMenu('friends'); U.openAddLink('toptop://add/DAD24X')",
 "invite-bar": FR_SETUP + "N.P.invites=[{party:'x',host:'p2',name:'Oksana-Longname',at:Date.now()}]; U.goMenu('play'); N.dropAsk('none')",
 "rooms-modes": "N.P.invites=[]; N.dropAsk('none'); RS.goRooms()",
 "rooms-dest": "RS.goRooms('destination')",
 "rooms-locked": "G.S.paid=null; RS.goRooms('survival')",
 "rooms-modes-locked": "G.S.paid=null; RS.goRooms(); document.querySelectorAll('.rmode')[3]?.click()",
 "rooms-group": "R.joinTeam('f1','Juno','normal'); R.joinTeam('f2','Bolt','hard'); RS.goRooms('sequence')",
 "play-hud": "U.play(L.levelsOf('sequence')[25])",
 "first-goal": INTRO % "0",
 "first-tip-walk": INTRO % "1" + TIP,
 "first-tip-turn": INTRO % "2" + TIP,
 "first-tip-edge": INTRO % "3" + TIP,
 "first-tip-danger": INTRO % "4" + TIP,
 "first-pause": INTRO % "1" + "; U.pauseAny()",
 "first-pick": "IN.startIntro(true); G.S.wing.st={...G.S.wing.st,cleared:true}; IN.introRoom(); (await import('/src/ui/skins.ts')).openPick(()=>{}); U.show('sPick')",
 "pause": "U.play(L.levelsOf('sequence')[25]); U.pauseAny()",
 "win": "U.play(L.levelsOf('collect')[24]); G.S.reward=123456; G.S.onWin()",
 "endless-hud": "U.playEndless(true)",
 "endless-over": "U.playEndless(true); G.S.onEndlessOver()",
 "menu-play-done": "U.goMenu('play')",
 "dungeon": "D.goDungeon()",
 "dungeon-search": "D.goDungeon(true)",
 "dungeon-ready": "D.goDungeon(); D.formGroupNow()",
 "room-hud": "R.joinTeam('f1','Juno','normal'); R.joinTeam('f2','Bolt','hard'); R.startRoom(RM.roomsOf('collect')[8]); for(let i=0;i<40;i++) MT.updateMatch(0.125)",
 "room-over": "R.joinTeam('f1','Juno','normal'); R.joinTeam('f2','Bolt','hard'); R.startRoom(RM.roomsOf('collect')[8]); for(let i=0;i<6000 && MT.M.active;i++) MT.updateMatch(0.125)",
 "rooms-guest": "N.P.role='guest'; N.P.hostId='h'; N.P.seats=[{k:'player',id:'h',name:'Maximilian'},{k:'player',id:'me',name:'Me'},{k:'open'},{k:'open'}]; RS.goRooms('waves')",
}
AUDIT = r"""() => {
  const vw=innerWidth, vh=innerHeight, out=[];
  const nm = e => e.id ? '#'+e.id : e.tagName.toLowerCase()+(typeof e.className==='string'&&e.className ? '.'+e.className.trim().split(/\s+/).join('.') : '');
  const path = e => { const a=[]; for(let x=e;x&&a.length<3;x=x.parentElement) a.unshift(nm(x)); return a.join('>'); };
  const scrolls = p => { const cs=getComputedStyle(p); return /(auto|scroll)/.test(cs.overflowY+' '+cs.overflowX); };
  const roots = [...document.querySelectorAll('.screen.on'), ...(document.querySelector('.screen.on') ? [] : [document.getElementById('hud')])].filter(Boolean);
  const seen = new Set();
  for (const root of roots) for (const el of [root, ...root.querySelectorAll('*')]) {
    const cs = getComputedStyle(el);
    if (cs.display==='none' || cs.visibility==='hidden' || el.closest('[hidden]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const own = [...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(' ').trim();
    const txt = (own || el.textContent || '').trim().replace(/\s+/g,' ').slice(0,40);
    const isText = !!own || ['BUTTON','INPUT'].includes(el.tagName) || el.matches('.progress,.coin,.teamchip,svg');
    // text cut inside its own box (ellipsis or hidden overflow)
    if (isText && el.tagName!=='CANVAS' && !['bLevelPlay','bModeSelect','bRoomNext'].includes(el.id) && /hidden|clip/.test(cs.overflowX+cs.overflowY+cs.textOverflow) && !scrolls(el)
        && (el.scrollWidth > el.clientWidth+1 || el.scrollHeight > el.clientHeight+2)) out.push(['truncated', path(el), `${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`, txt]);
    if (!isText) continue;
    // cut by an ancestor that hides overflow, or outside the screen, unless a scroller can reach it
    let cut = null;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (scrolls(p)) break;
      if (/hidden|clip/.test(ps.overflowX+ps.overflowY)) { const q=p.getBoundingClientRect(); if (r.right>q.right+1||r.bottom>q.bottom+1||r.left<q.left-1||r.top<q.top-1) { cut = nm(p); } break; }
    }
    const inScroller = (() => { for (let p=el.parentElement;p;p=p.parentElement) if (scrolls(p)) return true; return false; })();
    if (cut) out.push(['cut-by '+cut, path(el), `${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`, txt]);
    else if (!inScroller && (r.right>vw+1||r.bottom>vh+1||r.left<-1||r.top<-1)) out.push(['offscreen', path(el), `${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`, txt]);
  }
  return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
        total = {}
        for lang in LANGS:
            for (w,h) in SIZES:
                pg = await b.new_page(viewport={"width":w,"height":h})
                save = {"lang":lang,"endlessBest":12345,
                        "done":{f"d{i}":{"presses":123,"ticks":4567} for i in range(1,30)},"attempts":{"d30":1234}}
                await pg.add_init_script(f"localStorage.setItem('topTop.v1', {json.dumps(json.dumps(save))})")
                await pg.goto("http://localhost:5173/"); await pg.wait_for_timeout(1500)
                for name, js in STATES.items():
                    try:
                        await pg.evaluate(f"async () => {{ {IMPORTS} G.S.paid=null; MT.leaveMatch(); {js}; }}")
                    except Exception as e:
                        print("ERR", name, str(e)[:200]); continue
                    await pg.wait_for_timeout(250)
                    issues = await pg.evaluate(AUDIT)
                    for it in issues:
                        key = (name, it[0], it[1])
                        total.setdefault(key, []).append(f"{lang}@{w}x{h}: {it[2]} '{it[3]}'")
                    if SHOTS and issues: await pg.screenshot(path=f"/tmp/au_{name}_{lang}_{w}x{h}.png")
                await pg.close()
        for (name, kind, path), where in sorted(total.items()):
            print(f"[{name}] {kind}  {path}  ({len(where)}x)  e.g. {where[0]}" + (f" | {where[-1]}" if len(where)>1 else ""))
        await b.close()
if __name__ == "__main__": asyncio.run(main())
