#!/usr/bin/env bash
# The provenance gate's negative controls: each one corrupts a single fact and
# must be REJECTED for the reason it claims — the message is asserted, not merely
# a non-zero exit — and the clean run passes first, so a broken gate cannot pass
# by saying nothing. CI runs this file; run it locally the same way:
#
#   bash tools/source-provenance/controls.sh
#
# Every file it touches is restored on exit, whatever happens.
set -u
cd "$(dirname "$0")/../.."

work=$(mktemp -d)
allowlist=tools/source-provenance/slice-s2.tsv
origins=tools/source-provenance/slice-s2-origins.tsv
splash=apps/web/src/pages/onboarding/ui/splash-step.tsx
styles=apps/web/src/styles.css
probe=apps/web/src/pages/onboarding/ui/provenance-probe.ts
cssProbe=apps/web/src/provenance-probe.svg
for file in "$allowlist" "$origins" "$splash" "$styles"; do
  mkdir -p "$work/$(dirname "$file")"
  cp "$file" "$work/$file"
done
restore () {
  for file in "$allowlist" "$origins" "$splash" "$styles"; do cp "$work/$file" "$file"; done
  rm -f "$probe" "$cssProbe" apps/web/src/pages/onboarding/ui/provenance-absent.ts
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
corrupt () { # <label> <expected> <awk program> <file the message names> [record]
  record=${5:-$allowlist}
  awk -F'\t' -v OFS='\t' "$3" "$record" > "$record.tmp"
  mv "$record.tmp" "$record"
  reject "$1" "$2" check --file "$4"
  cp "$work/$record" "$record"
}

# The control's own clean run: a listed file passes.
check --file "$splash"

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
