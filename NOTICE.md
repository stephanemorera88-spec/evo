# Notice

EVO
Copyright (C) 2026 EVOIX LLC

EVO is released under the GNU Affero General Public License version 3. The full text is in `LICENSE`.

## Creature footage and images

`creatures/alive/states.mp4`, `creatures/alive-forms/forms.mp4`, `creatures/glass/albedo.jpg` and `creatures/glass/anatomy.jpg` are AI-generated. Stephane Morera made them in Google Flow with the Omni 2.1 model, from his own designs and prompts. `forms.mp4` is cut from five of those clips by `tools/alive-forms/cut-forms.mjs`. The source clips are kept out of this repository.

`docs/evo-alive-3d.jpg`, `docs/evo-analog-console.jpg`, `docs/evo-demo.mp4`, `docs/evo-wobble.jpg` and `docs/evo-wobble.mp4` come from a screen recording of EVO running, made by Stephane Morera.

## Third-party components

### JUCE 9.0.5

EVO is built on the JUCE framework, version 9.0.5, by Raw Material Software Limited. JUCE is used here under the AGPLv3, and its licence is in `vendor/JUCE/LICENSE.md`. JUCE is fetched separately and is not included in this repository. Clone it into `vendor/JUCE` at tag 9.0.5 before building.

### web/juce.js

`web/juce.js` is a copy of the JUCE WebView frontend (`@juce-framework/webview`), used under the same terms. Its header names "Copyright (c) Raw Material Software Limited" and states the open source licence in these words.

> You may also use this code under the terms of the AGPLv3:
> https://www.gnu.org/licenses/agpl-3.0.en.html

### three.js r175 and postprocessing 6.39.6

`creatures/alive-glow/effects.bundle.js` and `creatures/alive-3d/engine.bundle.js` bundle parts of three.js (`three` 0.175.0, by the three.js authors) and of postprocessing (`postprocessing` 6.39.6, by Raoul van Rüschen). esbuild builds the first from `tools/3d-stack/glow-effects.mjs` and the second from `tools/3d-stack/alive3d-engine.mjs`, which also pulls in three.js's `GLTFLoader` and `BufferGeometryUtils`. The library code in both bundles is unaltered and minified, and each bundle keeps the libraries' licence headers at its end. Their licences follow.

three.js is used under the MIT License.

> The MIT License
>
> Copyright © 2010-2025 three.js authors
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
> THE SOFTWARE.

postprocessing is used under the zlib License.

> Copyright © 2015 Raoul van Rüschen
>
> This software is provided 'as-is', without any express or implied warranty. In
> no event will the authors be held liable for any damages arising from the use of
> this software.
>
> Permission is granted to anyone to use this software for any purpose, including
> commercial applications, and to alter it and redistribute it freely, subject to
> the following restrictions:
>
> 1. The origin of this software must not be misrepresented; you must not claim
>    that you wrote the original software. If you use this software in a product,
>    an acknowledgment in the product documentation would be appreciated but is
>    not required.
>
> 2. Altered source versions must be plainly marked as such, and must not be
>    misrepresented as being the original software.
>
> 3. This notice may not be removed or altered from any source distribution.
