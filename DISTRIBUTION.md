# WhaleMaid complete installation

This is a multi-license distribution. WhaleMaid and its private core are MIT licensed. Source: https://github.com/Xiaxin1235/WhaleMaid

The separate AGPL-3.0-or-later companion fork 0.6.7 is included as an npm bundled dependency, with its corresponding source, LICENSE, THIRD_PARTY_NOTICES.md and artwork notices under node_modules/@takboo/dsh-coopanion. It retains its own package identity and license; its implementation is not copied into WhaleMaid's MIT source. The two plugins still communicate through public DSH services. Fork source: https://github.com/Xiaxin1235/dsh-coopanion/tree/02fd981e93f8c2f8f8e349897db7c73e080de045
Upstream and attribution: https://github.com/takboo/dsh-coopanion
WhaleMaid adapts the bundled copy's DSH engine and DSH peer ranges in package.json and the root of npm-shrinkwrap.json. Its code, artwork, sources and notices are unchanged. See release-source.json for the original archive SHA-256 and the supported range of this distribution, and scripts/bundled-companion.mjs in the WhaleMaid source for the packaging step. Other bundled runtime dependencies retain their own licenses. No package is published to the upstream npm account.
