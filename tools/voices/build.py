"""Render the spoken dialogue with Piper (offline neural TTS).

Reads every [speaker, text] line in src/story.js and writes
  assets/voices/<voice>/<hash>.wav  +  assets/voices/manifest.json
Re-run after editing dialogue:  tools/voices/.venv/bin/python tools/voices/build.py

Voices (all public domain / CC0 datasets, see assets/voices/CREDITS.md):
  emily        Dr. Emily   en_US-ljspeech-high
  z            Mr. Z      en_US-norman-medium
  xeno_male    Xeno       en_US-joe-medium      (robot FX applied in the browser)
  xeno_female  Xeno       en_US-kristin-medium  (robot FX applied in the browser)
  xeno_deep    Xeno       en_US-john-medium     (pitched down + FX in the browser)
"""
import hashlib, json, os, re, wave
from piper import PiperVoice, SynthesisConfig

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MODELS = os.path.join(ROOT, 'tools', 'voices', 'models')
OUT = os.path.join(ROOT, 'assets', 'voices')

VOICES = {
    'emily': ('en_US-ljspeech-high', dict(length_scale=0.95)),
    'z': ('en_US-norman-medium', dict(length_scale=1.05)),
    'xeno_male': ('en_US-joe-medium', dict(length_scale=1.1)),
    'xeno_female': ('en_US-kristin-medium', dict(length_scale=1.1)),
    'xeno_deep': ('en_US-john-medium', dict(length_scale=1.15)),
}
ROBOT = ['xeno_male', 'xeno_female', 'xeno_deep']      # every Z-bot uses Xeno's voice options for now
CAST = {'Emily': ['emily'], 'Z': ['z'], 'Xeno': ROBOT, 'Samur': ROBOT, 'ZPrime': ROBOT}

# how things should be pronounced
SAY = [
    (r'(\d+)\s?GHz\b', r'\1 gigahertz'), (r'\b(?:R?SFQ|RQL|AI)\b', lambda m: ' '.join(m.group(0))),
    (r'\bDr\. ', 'Doctor '), (r'Mr\. Z\b', 'Mister Zee'), (r'(?i)\bZ-PRIME\b', 'Zee Prime'), (r'(?i)\bZ-bots?\b', lambda m: 'Zee ' + m.group(0)[2:].lower()), (r'--', ', '),
    (r'\bVOID\b', 'Void'), (r'<3', ''), (r'\*[^*]*\*', ''), (r'\.\.\.', ', '),
]


def spoken(text):
    for pat, rep in SAY:
        text = re.sub(pat, rep, text)
    return re.sub(r'\s+', ' ', text).strip(' ,')


def lines():
    src = open(os.path.join(ROOT, 'src', 'story.js'), encoding='utf-8').read()
    for m in re.finditer(r"\[\s*'(\w+)'\s*,\s*'((?:[^'\\]|\\.)*)'", src):
        who, text = m.group(1), m.group(2).replace("\\'", "'")
        if who in CAST:
            yield who, text


def main():
    os.makedirs(OUT, exist_ok=True)
    loaded, manifest = {}, {}
    for who, text in lines():
        say = spoken(text)
        if who == 'ZPrime':
            say = say.lower()                  # shouted caps would be read letter by letter ("AM" -> "A.M.")
        if not re.search(r'[A-Za-z]', say):
            continue                                   # silent beats ("...", "*laughs*")
        key = f'{who}|{text}'
        for vid in CAST[who]:
            model, cfg = VOICES[vid]
            if vid not in loaded:
                loaded[vid] = PiperVoice.load(os.path.join(MODELS, model + '.onnx'))
            rel = f'{vid}/{hashlib.sha1(key.encode()).hexdigest()[:12]}.wav'
            path = os.path.join(OUT, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with wave.open(path, 'wb') as wf:
                loaded[vid].synthesize_wav(say, wf, syn_config=SynthesisConfig(**cfg))
            manifest.setdefault(key, {})[vid] = rel
            print(f'{vid:12s} {say}')
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    print(len(manifest), 'lines')


if __name__ == '__main__':
    main()
