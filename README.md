# Filesystem snapshot — INCOMPLETE, do not delete sources

Archives from C:/dev/sandbox/seeFactory and C:/dev/sandbox/seeFactoryMiniApp; created with bsdtar in this session. Includes ignored files and .git directories insofar as archive creation could read them; archives are not proof of completeness or point-in-time consistency.

MiniApp archive creation exited 1: could not stat node_modules/.pnpm/node_modules/seefactory-backend/node_modules/.pnpm/node_modules/@types/body-parser. Tar lists 58003 and 271812 entries, respectively. The independent inventory observed 49819 regular files + 6661 dirs + 5 links and 339721 files + 67705 dirs + 26739 links, respectively; entry types and counts have not been reconciled. Do not claim full coverage. Windows junctions, ACLs, alternate data streams, sparse/hard links, concurrent changes and reparse semantics are not verified.

To check and reconstruct on a trusted system: sha256sum -c SHA256SUMS; cat seeFactory.tar.gz.part* > seeFactory.tar.gz; cat seeFactoryMiniApp.tar.gz.part* > seeFactoryMiniApp.tar.gz; then sha256sum the outputs. Expected whole hashes: seeFactory 3d7bf2a622d5e82984f86baf398ac5857c4770318fcf3a0fbc0f1200a8e9e881; MiniApp 10b07ddfd837e00d7ba4b7fa1936aaf0a404721c7594b9bea2e840208db3586e.
