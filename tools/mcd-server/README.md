# McD-Server jobs for Jarvis

McD-Server is the MacBook Air in the office that never sleeps (`johns-macbook-air-2.local`). These scripts
make it do three house jobs. They install into `~/Library/Application Support/JarvisServer` and run as
launchd agents. They use the private Node.js that the house guide installed (`tools/house-guide`).

| Job | launchd label | When | What |
|---|---|---|---|
| Wall feed | `com.mcd.jarvisserver.feed` | every 10 minutes | Builds the Wall's calendar and weather feed and pushes it to the Wall Worker. Same code as the GitHub workflow (`cloudflare/wall/builder`). |
| TV updates | `com.mcd.jarvisserver.tvupdate` | every 30 minutes | Installs the latest Jarvis release on each TV over adb. Rules at the top of `update-tvs.sh`. |
| Status page | `com.mcd.jarvisserver.serve` | always | `http://johns-macbook-air-2.local:8788/status.json`: feed result, each TV's version, last log lines. |

## Install

On McD-Server, in Terminal:

```
curl -fsSL https://raw.githubusercontent.com/jmcdermott0/McD-TV/main/tools/mcd-server/bootstrap.sh | bash
```

Or copy this folder to McD-Server and double-click `Install McD-Server.command`. The installer stops on any
other Mac before it changes anything. It is safe to run again; that is also how to update the scripts.

After the install, two things are needed once:

1. **Feed key.** The installer makes this Mac's own feed key and writes the public half to
   `out/feed-pubkey.txt`. Put that value in `cloudflare/wall/wrangler.jsonc` as `vars.FEED_PUBKEY` and push.
   Until then the Worker refuses this Mac's feed and the GitHub workflow keeps building it.
2. **adb.** Each TV must allow McD-Server once: turn on ADB debugging on the TV, wait for the next run, and
   choose "Always allow" on the TV. `status.json` lists a TV that has not allowed it as "not allowed".
   To skip the prompts, copy `~/.android/adbkey` and `adbkey.pub` from the Mac that the TVs already allow.

3. **One update by hand.** The updater leaves a TV alone until it runs a build from December 24, 2026 or later
   (older builds open themselves and play the intro after an update). Press **Update Jarvis** on each TV once.

## Remove

`bash ~/Library/Application\ Support/JarvisServer/uninstall.sh`

## Checks

- `bash update-tvs.sh --check` reports each TV and installs nothing.
- Logs: `~/Library/Application Support/JarvisServer/logs/`.
