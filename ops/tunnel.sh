#!/bin/bash
set -eu
name=vertile-flags
host=${1:?Pass a hostname in your Cloudflare zone}
bin=$(command -v cloudflared)
id=$("$bin" tunnel list --output json | jq -r '.[] | select(.name=="vertile-flags") | .id')
if [ -z "$id" ]; then
  "$bin" tunnel create "$name"
  id=$("$bin" tunnel list --output json | jq -r '.[] | select(.name=="vertile-flags") | .id')
fi
test -n "$id" && test -f "$HOME/.cloudflared/$id.json" || exit 1
config="$HOME/.cloudflared/$name.yml"
cat > "$config" <<YAML
tunnel: $id
credentials-file: $HOME/.cloudflared/$id.json
ingress:
  - hostname: $host
    path: ^/ofrep/v1/evaluate/flags/[a-z0-9][a-z0-9.-]*$
    service: http://127.0.0.1:10310
  - service: http_status:404
YAML
"$bin" tunnel --config "$config" ingress validate
label=ai.vertile.flags
plist="$HOME/Library/LaunchAgents/$label.plist"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>$label</string>
<key>ProgramArguments</key><array><string>$bin</string><string>tunnel</string><string>--config</string><string>$config</string><string>run</string><string>$id</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>StandardErrorPath</key><string>$HOME/Library/Logs/$label.log</string>
</dict></plist>
PLIST
plutil -lint "$plist"
launchctl bootstrap "gui/$(id -u)" "$plist"
"$bin" tunnel route dns "$id" "$host"
