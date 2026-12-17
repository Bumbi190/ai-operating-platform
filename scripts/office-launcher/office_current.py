"""Open the delivered playable Office on Hultgren. The URL never selects a map."""
import ctypes
import json
import os
from pathlib import Path
import re
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from office_launcher import WindowsBackend

ROOT = Path(r'D:\Projekt\Omnira')
PROJECT = ROOT / 'Arbetsyta/Design/Agent-Campus-3D/UnrealPilot/Omnira_Office_StairYield_Preview_20261121/OmniraOfficeGuest.uproject'
ENGINE = Path(r'C:\Program Files\Epic Games\UE_5.8\Engine\Binaries\Win64\UnrealEditor.exe')
URI = 'omnira-office-current://open'
MAP_PREFIX = '/Game/OmniraRealismLab/Maps/Previews/'
STATE = ROOT / 'Verifiering/office-dashboard-launcher'


def delivered_world():
    # Only the newest published handoff section counts. Ignore maps being edited.
    section = (PROJECT.parent / 'AGENTS.md').read_text(encoding='utf-8-sig').split('\n# ', 1)[0]
    folder = re.search(r'D:/Projekt/Omnira/Verifiering/(office-[a-z0-9-]+)/CONTINUE_HERE\.md', section)
    level = re.search(re.escape(MAP_PREFIX) + r'(Omnira_Office_[A-Za-z0-9_]+)', section)
    if not folder or not level:
        raise ValueError('Kontorets aktuella spelversion kunde inte identifieras.')
    review = ROOT / 'Verifiering' / folder[1]
    world = level[0]
    proof = json.loads((review / 'build-complete.json').read_text(encoding='utf-8-sig'))
    game = json.loads((review / 'game-launch.json').read_text(encoding='utf-8-sig'))
    if (proof.get('passed') is not True or proof.get('map') != world
            or game.get('args', [])[1:4] != [str(PROJECT), world, '-game']
            or world not in (review / 'CONTINUE_HERE.md').read_text(encoding='utf-8-sig')
            or not (PROJECT.parent / 'Content/OmniraRealismLab/Maps/Previews' / (level[1] + '.umap')).is_file()
            or not PROJECT.is_file() or not ENGINE.is_file()):
        raise ValueError('Kontorets sparade spelversion kunde inte verifieras.')
    return world


def open_world(uri, backend):
    if uri not in (URI, URI + '/'):
        raise ValueError('Ogiltig Office-länk.')
    world = delivered_world()
    with backend.lock():
        running = backend.running()
        for proc in running:
            args = proc.argv
            if (len(args) > 3 and Path(args[0]) == ENGINE and Path(args[1]) == PROJECT
                    and args[2] == world and '-game' in args[3:]
                    and not any(a.lower() in ('-renderoffscreen', '-nullrhi', '-unattended') for a in args)):
                return dict(status='already_running', world=world, pid=proc.pid, focused=backend.focus(proc.pid))
        if running:
            return dict(status='busy', world=world)
        env = dict(os.environ)
        for key, name in [('TEMP', 'temp'), ('TMP', 'temp'), ('APPDATA', 'appdata'), ('LOCALAPPDATA', 'localappdata')]:
            directory = STATE / name
            directory.mkdir(parents=True, exist_ok=True)
            env[key] = str(directory)
        cache = ROOT / 'Verifiering/office-v153-continuation-20261127'
        env.update({'UE-LocalDataCachePath': str(cache / 'ddc'), 'UE-ZenDataPath': str(cache / 'zen')})
        quality = ','.join('sg.' + item + 'Quality 3' for item in
                           ('ViewDistance','Shadow','GlobalIllumination','Reflection','Texture','Effects','PostProcess','AntiAliasing','Foliage','Shading'))
        args = [str(ENGINE), str(PROJECT), world, '-game', '-dx12', '-EnablePlugins=JsonBlueprintUtilities',
                '-NoSplash', '-nop4', '-NoLiveCoding', '-offline', '-windowed', '-ResX=1600', '-ResY=900',
                '-UserDir=' + str(STATE / 'user') + '/', '-abslog=' + str(STATE / 'game.log'),
                '-ExecCmds=' + quality + ',t.MaxFPS 60,r.ScreenPercentage 100,r.VSync 0']
        proc = subprocess.Popen(args, cwd=PROJECT.parent, env=env)
        return dict(status='started', world=world, pid=proc.pid)


if __name__ == '__main__':
    try:
        if len(sys.argv) != 2:
            raise ValueError('Ogiltig Office-länk.')
        result = open_world(sys.argv[1], WindowsBackend())
        STATE.mkdir(parents=True, exist_ok=True)
        tmp = STATE / ('last-' + str(os.getpid()) + '.tmp')
        tmp.write_text(json.dumps(result), encoding='utf-8')
        tmp.replace(STATE / 'last-result.json')
        if result['status'] == 'busy':
            raise RuntimeError('Unreal används redan. Öppna Office igen när det pågående Unreal-arbetet är klart.')
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        if sys.stderr:
            print(str(error), file=sys.stderr)
        else:
            ctypes.windll.user32.MessageBoxW(None, str(error), 'Omnira Office', 0x40)
        sys.exit(1)
