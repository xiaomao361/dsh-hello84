# SoftDisk Drop-In Floppies (`registry/drops/`)

Drop any validated `.h84.json` (`h84-package/v1`) floppy package into this folder to publish or hot-update it on the official SoftDisk registry **without modifying plugin source code or bloating `lib/client.js`**.

## Quick Commands

```bash
# 1. Add or update a .h84.json floppy (validates manifest & inline JS syntax)
npm run registry:add -- ~/Downloads/my-app.h84.json

# 2. Bump patch version and publish directly to https://h84.zhou-wei.com/
npm run registry:add -- ~/Downloads/my-app.h84.json --bump patch --deploy

# 3. Rebuild & deploy all official + drop-in apps (with live verification)
npm run registry:deploy
```

- Same-ID drop-ins with a `>=` version override built-in catalog entries in `registry/registry.json`.
- Stale files in `registry/apps/` are automatically pruned on rebuild and deploy.
