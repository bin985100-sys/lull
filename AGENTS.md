# Publishing Lull

Read `deploy/RELEASE-STORAGE.md` before staging or publishing app binaries.
Run `deploy/release-preflight.py` on the production filesystem with the complete
incoming byte budget and temporary archive peak before uploading. Run it again
without incoming bytes immediately before changing the live website. Both checks
must pass; retain at least 1152 MiB free for audio preparation.

Do not lower the audio service's production disk reserve to make a release fit.
If capacity is insufficient, archive exact obsolete build artifacts only after
verifying an off-server copy. Preserve the current and previous release, active
download links, user libraries, playlists and credentials.

The public `/api/health` response alone does not prove music works. Validate a
cold audio request, byte ranges and complete decoding after a release. Check the
published APK's complete hash and native version, rather than its approximate
file size or a previous local installer.
