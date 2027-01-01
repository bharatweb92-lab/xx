#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p app/libs app/src/main/assets
base=https://github.com/k2-fsa/sherpa-onnx/releases/download
model=sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl --retry 3 -fsSL "$base/v1.12.20/sherpa-onnx-1.12.20.aar" -o app/libs/sherpa.aar
unzip -p app/libs/sherpa.aar classes.jar > "$tmp/classes.jar"
jar tf "$tmp/classes.jar" | grep KeywordSpotter
curl --retry 3 -fsSL "$base/kws-models/$model.tar.bz2" -o "$tmp/kws.tar.bz2"
echo "e3905b1258b577d8d374db798618602ceaaff5805cbf9b356ab25267cd98144d  app/libs/sherpa.aar" | sha256sum -c -
echo "f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a  $tmp/kws.tar.bz2" | sha256sum -c -
tar -xjf "$tmp/kws.tar.bz2" -C "$tmp"
dest=app/src/main/assets/wake
mkdir -p "$dest"
for part in encoder decoder joiner; do
    cp "$tmp/$model"/$part-*.int8.onnx "$dest/$part.onnx"
done
cp "$tmp/$model/tokens.txt" "$dest"
python3 -m venv "$tmp/env"
"$tmp/env/bin/pip" install -q sentencepiece==0.2.1
"$tmp/env/bin/python" - "$tmp/$model/bpe.model" "$dest" <<'PY'
import sys,pathlib,sentencepiece
sp=sentencepiece.SentencePieceProcessor(model_file=sys.argv[1])
p=pathlib.Path(sys.argv[2])
pieces=sp.encode('NOVA',out_type=str)
assert pieces and set(pieces)<=set(l.split()[0] for l in (p/'tokens.txt').read_text().splitlines() if l.strip())
print('Wake tokens',pieces)
(p/'keywords.txt').write_text(' '.join(pieces)+' @NOVA\n')
PY
curl -fsSL https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v1.12.20/LICENSE -o "$dest/sherpa-LICENSE"
