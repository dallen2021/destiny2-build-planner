# What the MIT license covers

The [MIT license](LICENSE) covers this project's own code and documentation. It
does not cover the project's logo or the third-party material below.

## Logo

Copyright (c) 2026 dallen2021. All rights reserved.

The D2 Build Planner logo is not under the MIT license. This applies to
`public/brand/d2-logo-c.png`, `src/app/icon.svg` and the logo wherever else it
appears, including screenshots. If you publish your own version of the app, use
your own logo.

## Bungie

This is an independent fan project. It is not made, endorsed or supported by
Bungie. Destiny, Destiny 2 and Bungie are trademarks of Bungie, Inc.

These parts contain or come from Bungie's material:

- `public/planner/`: Guardian images rendered from Destiny 2 gear models
- Game names, descriptions, icon paths and values taken from the Destiny 2
  manifest, including `catalog.json.gz`, `game.json`, `sample-manifest.json`,
  `weapon-curves.json` and `abilities/catalog.json` in `src/lib/planner/`
- Destiny 2 images visible in screenshots of the app
- Icons and 3D gear models, which the app loads from Bungie at runtime
- `docs/bungie-openapi-2.json`, `docs/bungie-api-reference.md` and
  `docs/bungie-api-reference.firecrawl.md`: copies of Bungie's API reference,
  under the [BSD 3-Clause license](#bungie-api-license) below

Bungie's [terms](https://www.bungie.net/en/View/Bungie/terms) apply to its
material and API. To run your own copy, register your own application with
Bungie.

## shadcn/ui

The files in `src/components/ui/`, except `app-header.tsx`, are adapted from
[shadcn/ui](https://github.com/shadcn-ui/ui). Copyright (c) 2023 shadcn. They
use the MIT license, with the same permission notice and disclaimer as
[LICENSE](LICENSE).

## Packages and fonts

npm packages keep their own licenses, which `npm install` places in
`node_modules`. The site also serves two fonts under the SIL Open Font License
1.1. Their full notices are in
[`public/font-licenses.txt`](public/font-licenses.txt), which is published with
the site at `/font-licenses.txt`.

- Geist: Copyright (c) 2023 Vercel, in collaboration with basement.studio
- Barlow Condensed: Copyright 2017 The Barlow Project Authors

## Bungie API license

```text
BSD 3-Clause License

Copyright (c) 2025, Bungie, Inc.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
