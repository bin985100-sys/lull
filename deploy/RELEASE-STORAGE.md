Before uploading release binaries, run `release-preflight.py` on the production
filesystem with the total **new** installer/APK bytes and the largest temporary
archive size. The command must pass before staging starts. Retained hardlinks do
not count as new bytes.

Immediately before changing the website links, run it again without incoming or
scratch bytes. Stop publication when either check fails. The 1152 MiB minimum
keeps the relay's default 1024 MiB free-space guard plus 128 MiB for preparing
audio. Do not lower the relay's production reserve to make a release pass.

After publication, verify a cold real audio file through `/api/stream`, including
HTTP byte ranges and decoding to its expected end. `/api/health` alone currently
checks the resolver and does not prove that audio can be prepared on disk.

When archiving obsolete build backups, preserve a verified copy off the server
before removing that exact backup. Keep the current downloads and previous
release available for rollback. User libraries, credentials and playlists are
outside release cleanup.
