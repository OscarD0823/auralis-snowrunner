# SnowRunner Tools Menu (independent native component)

The live-session feature starts the independent executables and communicates
with the public local IPC of
[hrobarikt/snowrunner-toolsmenu](https://github.com/hrobarikt/snowrunner-toolsmenu),
base commit `cbf396cb3f1f0f77ac7e3c72815cf90c7ff8a435`, licensed under GPL-3.0.
Studio's [cargo shortcut patch](native/srtm-cargo.patch) uses the same license.
No native code from that component is linked into the MIT editor.

The installed `resources/.runtime-tools/` directory includes `LICENSE.txt`
with the component's full license, `source.zip` with its complete corresponding
source and build instructions, and `manifest.json` with the source commit and
binary SHA-256 hashes. Its source archive also retains all upstream notices for
its dependencies. This independent component is not relicensed under MIT.

# CombineXMesh format reader

The TypeScript CombineXMesh parser is adapted from
[Brooen/Snowrunner-Model-Importer](https://github.com/Brooen/Snowrunner-Model-Importer),
licensed under MIT. This attribution is a license notice, not a GitHub collaborator.

Copyright (c) 2024 Brooen1

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
