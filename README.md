# Small World

A tiny top-down island adventure for Android. Explore the island, help the villagers, and find the 5 Star Shards to relight the Star Fountain.

## Install on your phone

1. On your Android phone, open the **[latest release](../../releases/latest)** and tap **SmallWorld.apk**.
2. Open the downloaded file and tap **Install**. The first time, Android asks you to allow installs from your browser: allow it, then go back and tap Install.
3. New versions install over the old one and keep your saved game.

## How to play

- **Drag anywhere** on the screen to walk.
- **A button**: talk, shake trees, break rocks, dig.
- **Map button** (top right): see the parts of the island you've explored.
- The game saves automatically.

## How it's built

- The game is plain HTML5 canvas + JavaScript in `app/src/main/assets/` (no external assets: art and sound are generated in code). You can open `index.html` in any browser to play/test it.
- A small Android app (`MainActivity.java`) shows it full screen in a WebView.
- Every push to `main` runs `.github/workflows/build.yml`, which builds a signed APK and publishes it as a new GitHub Release.
- `app/smallworld.keystore` is a hobby signing key (password in `app/build.gradle`) so updates install over earlier versions. Use a private key instead if you ever publish to the Play Store.
