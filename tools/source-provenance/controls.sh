#!/usr/bin/env bash
# The provenance gate's negative controls: each one corrupts a single fact and
# must be REJECTED for the reason it claims — the message is asserted, not merely
# a non-zero exit. The clean case checks the provisioned archive, or proves
# it fails closed without one. CI runs this file; run it locally the same way:
#
#   bash tools/source-provenance/controls.sh
#
# Every file it touches is restored on exit, whatever happens.
set -u
cd "$(dirname "$0")/../.."

work=$(mktemp -d)
allowlist=tools/source-provenance/slice-s2.tsv
origins=tools/source-provenance/slice-s2-origins.tsv
targets=tools/source-provenance/slice-s2-targets.txt
document=apps/web/index.html
splash=apps/web/src/pages/onboarding/ui/splash-step.tsx
styles=apps/web/src/styles.css
probe=apps/web/src/pages/onboarding/ui/provenance-probe.ts
cssProbe=apps/web/src/provenance-probe.svg
# Committed files under a `node_modules` segment (the P1 probe): one outside any
# install root, one inside the app's own install root. Both are staged with
# `git add -N`, so git tracks them as committed source while the control runs.
nmProbe=docs/node_modules/provenance-probe.js
pkgProbeDir=apps/web/node_modules/ry-provenance-probe
for file in "$allowlist" "$origins" "$targets" "$document" "$splash" "$styles"; do
  mkdir -p "$work/$(dirname "$file")"
  cp "$file" "$work/$file"
done
restore () {
  for file in "$allowlist" "$origins" "$targets" "$document" "$splash" "$styles"; do cp "$work/$file" "$file"; done
  rm -f "$probe" "$cssProbe" apps/web/src/pages/onboarding/ui/provenance-absent.ts
  git rm -q --cached --ignore-unmatch -- "$nmProbe" "$pkgProbeDir/index.js" "$pkgProbeDir/package.json" >/dev/null 2>&1
  rm -rf "$nmProbe" "$pkgProbeDir"
  rmdir docs/node_modules docs 2>/dev/null
  git checkout -- apps/web/src/pages/onboarding/ui/style-switch.tsx 2>/dev/null || true
  rm -rf "$work"
}
trap restore EXIT

check () { node tools/source-provenance/check.mjs "$@"; }
reject () { # <label> <expected message> <command...>
  label=$1 expected=$2
  shift 2
  if output=$("$@" 2>&1); then
    echo "$label: the allowlist accepted it"; echo "$output"; exit 1
  fi
  case "$output" in
    *"$expected"*) echo "$label: rejected (${expected})" ;;
    *) echo "$label: rejected for the wrong reason"; echo "$output"; exit 1 ;;
  esac
}
# Re-record one listed file's approval line as a reviewer who approved its new
# bytes would: the file itself is then NOT the defect, so the control isolates
# the one fact it is about (the asset it pulls in, unnamed).
approve () { # <path>
  line=$(check --measure | awk -F'\t' -v path="$1" '$1 == path')
  [ -n "$line" ] || { echo "approve: no measured line for $1"; exit 1; }
  awk -F'\t' -v OFS='\t' -v path="$1" -v line="$line" '$1 == path { print line; next } { print }' "$targets" > "$targets.tmp"
  mv "$targets.tmp" "$targets"
}
corrupt () { # <label> <expected> <awk program> <file the message names> [record]
  record=${5:-$allowlist}
  awk -F'\t' -v OFS='\t' "$3" "$record" > "$record.tmp"
  mv "$record.tmp" "$record"
  reject "$1" "$2" check --file "$4"
  cp "$work/$record" "$record"
}

# Separate a missing input from each negative control. Asset and ledger
# validations still run before the archive check, with no bypass in proof mode.
if [ -n "${ROBOTYARD_SOURCE_ARCHIVE:-}" ] && [ -f "$ROBOTYARD_SOURCE_ARCHIVE" ]; then
  check --file "$splash" || exit 1
else
  reject missing-source-archive 'missing frozen source archive' check --file "$splash"
fi
reject wrong-source-archive 'frozen source archive does not match' env \
  ROBOTYARD_SOURCE_ARCHIVE="$work/$allowlist" \
  ROBOTYARD_SOURCE_ARCHIVE_SHA256="$(printf '%064d' 0)" \
  node tools/source-provenance/check.mjs --file "$splash"

# Reachability: a reached but unlisted source, a bundler URL asset, a missing edge.
printf 'export const provenanceProbe = 1;\n' > "$probe"
printf '\nimport "./provenance-probe.ts";\n' >> "$splash"
reject reached-unlisted 'reached but unlisted product source' check --file "$splash"
cp "$work/$splash" "$splash"

printf '\nconst probe = new URL("./provenance-probe.ts", import.meta.url).href;\nvoid probe;\n' >> "$splash"
reject bundler-url-edge 'reached but unlisted product source' check --file "$splash"
cp "$work/$splash" "$splash"
rm -f "$probe"

printf '\nimport "./provenance-absent.ts";\n' >> "$splash"
reject missing-local-edge 'unresolved local import' check --file "$splash"
cp "$work/$splash" "$splash"

# Every reachable CSS asset: a stylesheet's BARE relative url() is a file Vite
# ships beside the stylesheet, not a package to skip (the fifth review's probe),
# and one that names nothing is refused rather than walked past.
printf '<svg xmlns="http://www.w3.org/2000/svg"/>\n' > "$cssProbe"
printf "\n.ry-provenance-probe { background: url('provenance-probe.svg'); }\n" >> "$styles"
reject unlisted-css-asset 'reached but unlisted product source' check --file "$styles"
cp "$work/$styles" "$styles"
printf '\n.ry-provenance-probe { background: url(provenance-probe.svg); }\n' >> "$styles"
reject unlisted-css-asset-unquoted 'reached but unlisted product source' check --file "$styles"
cp "$work/$styles" "$styles"
rm -f "$cssProbe"
printf "\n.ry-provenance-probe { background: url('provenance-absent.svg'); }\n" >> "$styles"
reject missing-css-asset 'unresolved stylesheet edge' check --file "$styles"
cp "$work/$styles" "$styles"

# What Vite SHIPS, whatever syntax pulled it in (AD-011, the sixth review's
# probe): a string source in `image-set()` and `-webkit-image-set()` carries no
# `url()`, an `@font-face` source comes with `format()`, and `index.html` names
# assets of its own. Each time the importing file's approval is re-recorded, so
# the unlisted SVG Vite emits is the only unnamed fact, and it must be named.
shipped=$'unlisted product source:\n  apps/web/src/provenance-probe.svg'
printf '<svg xmlns="http://www.w3.org/2000/svg"/>\n' > "$cssProbe"
printf "\n.ry-provenance-probe { background-image: image-set('provenance-probe.svg' 1x); }\n" >> "$styles"
approve "$styles"
reject shipped-image-set "$shipped" check --file "$styles"
cp "$work/$styles" "$styles"; cp "$work/$targets" "$targets"
printf '\n.ry-provenance-probe { background-image: -webkit-image-set("provenance-probe.svg" 1x); }\n' >> "$styles"
approve "$styles"
reject shipped-webkit-image-set "$shipped" check --file "$styles"
cp "$work/$styles" "$styles"; cp "$work/$targets" "$targets"
printf "\n@font-face { font-family: ProvenanceProbe; src: url(provenance-probe.svg#probe) format('svg'); }\n" >> "$styles"
approve "$styles"
reject font-face-format "$shipped" check --file "$styles"
cp "$work/$styles" "$styles"; cp "$work/$targets" "$targets"
sed -i 's|</head>|  <link rel="icon" href="/src/provenance-probe.svg" />\n  </head>|' "$document"
approve "$document"
reject shipped-document-link "$shipped" check --file "$document"
cp "$work/$document" "$document"; cp "$work/$targets" "$targets"

# The document's inline asset forms (AD-011, the ninth review's probes): an
# inline `<style>` block, a `style=` attribute and an SVG `<image href>`, each
# with `?inline`, which Vite folds into `index.html` as a data URI. First with
# the unlisted SVG — the input walk must reach it and name it — then with a
# LISTED asset, so the shipped-output scan alone must refuse the inlined bytes.
reached=$'reached but unlisted product source:\n  apps/web/src/provenance-probe.svg'
listed=/src/pages/onboarding/ui/assets/inter-variable.woff2
inline_form () { # <label> <expected> <markup>
  python3 -c 'import sys; p=sys.argv[1]; s=open(p).read(); open(p, "w").write(s.replace("<div id=\"root\"></div>", "<div id=\"root\"></div>\n    " + sys.argv[2], 1))' "$document" "$3"
  approve "$document"
  reject "$1" "$2" check --file "$document"
  cp "$work/$document" "$document"; cp "$work/$targets" "$targets"
}
inline_form inline-style-block "$reached" "<style>.ry-provenance-probe { background-image: url('/src/provenance-probe.svg?inline'); }</style>"
inline_form inline-style-attribute "$reached" "<div style=\"background-image: url('/src/provenance-probe.svg?inline')\"></div>"
inline_form svg-image-href "$reached" '<svg><image href="/src/provenance-probe.svg?inline"/></svg>'
inline_form shipped-style-block 'inline data: URI in shipped document' "<style>.ry-provenance-probe { background-image: url('$listed?inline'); }</style>"
inline_form shipped-style-attribute 'inline data: URI in shipped document' "<div style=\"background-image: url('$listed?inline')\"></div>"
inline_form shipped-svg-image-href 'inline data: URI in shipped document' "<svg><image href=\"$listed?inline\"/></svg>"
rm -f "$cssProbe"

# A `node_modules` segment is a name, not an origin (AD-011; the P1 probe). A
# file committed under one ships like any other source, so it must be named:
# outside the product tree it cannot be, and even inside the app's own install
# root a tracked file is not an installed dependency. The importer is approved
# each time, so the committed file is the only unnamed fact.
mkdir -p "$(dirname "$nmProbe")"
printf 'globalThis.__ryProvenanceProbe = 1;\n' > "$nmProbe"
git add -f -N -- "$nmProbe"
printf '\nimport "../../../../../../%s";\n' "$nmProbe" >> "$splash"
approve "$splash"
reject committed-node-modules $'unlisted product source:\n  '"$nmProbe" check --file "$splash"
cp "$work/$splash" "$splash"; cp "$work/$targets" "$targets"
mkdir -p "$pkgProbeDir"
printf 'globalThis.__ryProvenanceProbe = 2;\n' > "$pkgProbeDir/index.js"
printf '{ "name": "ry-provenance-probe", "main": "index.js" }\n' > "$pkgProbeDir/package.json"
git add -f -N -- "$pkgProbeDir/index.js" "$pkgProbeDir/package.json"
printf '\nimport "ry-provenance-probe";\n' >> "$splash"
approve "$splash"
reject committed-install-root $'unlisted product source:\n  '"$pkgProbeDir/index.js" check --file "$splash"
cp "$work/$splash" "$splash"; cp "$work/$targets" "$targets"
git rm -q --cached -- "$nmProbe" "$pkgProbeDir/index.js" "$pkgProbeDir/package.json"
rm -rf "$nmProbe" "$pkgProbeDir"; rmdir docs/node_modules docs 2>/dev/null

# Remote forms survive bundling without a source filename. Approve the edited
# importer, not its referenced asset, and demand the dependency-specific error.
printf '\n.ry-provenance-probe { background-image: image-set("https://example.invalid/probe.svg" 1x); }\n' >> "$styles"
approve "$styles"
reject remote-image-set 'unapproved stylesheet asset reference' check --file "$styles"
cp "$work/$styles" "$styles"; cp "$work/$targets" "$targets"
printf '\n.ry-provenance-probe { background-image: -webkit-image-set("https://example.invalid/probe.svg" 1x); }\n' >> "$styles"
approve "$styles"
reject remote-webkit-image-set 'unapproved stylesheet asset reference' check --file "$styles"
cp "$work/$styles" "$styles"; cp "$work/$targets" "$targets"
sed -i 's|</head>|  <link rel="icon" href="https://example.invalid/probe.svg" />\n  </head>|' "$document"
approve "$document"
reject remote-document-link 'unapproved document asset reference' check --file "$document"
cp "$work/$document" "$document"; cp "$work/$targets" "$targets"
printf '\n@media screen { @import "https://example.invalid/probe.css" print; }\n' >> "$styles"
approve "$styles"
reject remote-media-import 'unapproved stylesheet asset reference' check --file "$styles"
cp "$work/$styles" "$styles"; cp "$work/$targets" "$targets"

# The frozen source pin: another syntactically valid commit of the same source,
# an abbreviation of the frozen one, and the in-tree base mistyped by one digit
# (the record carried exactly that until the gate enforced the pin).
corrupt unpinned-source 'source pin is not the frozen timon' '
  BEGIN { done = 0 }
  !done && $6 ~ /^timon@/ { $6 = "timon@0123456789abcdef0123456789abcdef01234567"; done = 1 }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-shell.tsx
corrupt abbreviated-pin 'source pin is not the frozen timon' '
  BEGIN { done = 0 }
  !done && $6 ~ /^timon@/ { $6 = "timon@7b9d665"; done = 1 }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-shell.tsx
corrupt mistyped-base-pin 'source pin is not the frozen robotyard' '
  BEGIN { done = 0 }
  !done && $6 ~ /^robotyard@/ { $6 = "robotyard@8f65fca7f939f815b17e49849ad8e8e1b1e0304"; done = 1 }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-page.tsx
corrupt origin-record-pin 'source pin disagrees with the origin record' '
  BEGIN { done = 0 }
  !done && $4 ~ /^timon@/ { $4 = "timon@0123456789abcdef0123456789abcdef01234567"; done = 1 }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-shell.tsx "$origins"

# The delta bound to its source: unrelated prose in place of the approved delta,
# on a ported row and on an in-tree one, is not the delta that was approved.
corrupt unexplained-delta 'approved delta does not match its source' '
  $2 == "apps/web/src/pages/onboarding/ui/onboarding-shell.tsx" { $8 = "reviewed elsewhere; see the PR" }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-shell.tsx
corrupt unexplained-in-tree-delta 'approved delta does not match its source' '
  $2 == "apps/web/src/pages/onboarding/ui/onboarding-page.tsx" { $8 = "reviewed elsewhere; see the PR" }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-page.tsx
corrupt moved-source-path 'approved delta does not match its source' '
  $2 == "apps/web/src/pages/onboarding/ui/style-switch.tsx" { $5 = "app/src/components/onboarding/steps/splash.tsx" }
  { print }' apps/web/src/pages/onboarding/ui/style-switch.tsx

# An approved delta is the bytes it was measured on, in both records.
corrupt unrecorded-source-digest 'source digest disagrees with the origin record' '
  BEGIN { done = 0 }
  !done && $7 ~ /^[0-9a-f]{64}$/ { $7 = substr($7, 1, 63) (substr($7, 64, 1) == "0" ? "1" : "0"); done = 1 }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-shell.tsx
corrupt placeholder-source-digest 'placeholder sha256 of the source' '
  BEGIN { done = 0 }
  !done && $7 ~ /^[0-9a-f]{64}$/ { $7 = sprintf("%064d", 0); done = 1 }
  { print }' apps/web/src/pages/onboarding/ui/onboarding-shell.tsx

printf '\n// provenance drift\n' >> apps/web/src/pages/onboarding/ui/style-switch.tsx
reject approved-target-changed 'approved target changed' check --file apps/web/src/pages/onboarding/ui/style-switch.tsx
git checkout -- apps/web/src/pages/onboarding/ui/style-switch.tsx

echo 'provenance controls: every corruption rejected for its stated reason'
