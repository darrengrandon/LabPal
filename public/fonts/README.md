# Inspector lettering fonts

Used only inside the 3D Inspector's canvas textures (printed lettering on modelled parts). They
are loaded through the FontFace API by `src/lib/hardware/textures.ts`, never by CSS, so the
app's interface type (IBM Plex Sans and Mono, from @fontsource) is unchanged.

| File | Family | Use | Licence |
| --- | --- | --- | --- |
| `chakra-petch-latin-700.woff2` | Chakra Petch Bold | NVIDIA cards | SIL OFL 1.1, `OFL-ChakraPetch.txt` |
| `michroma-latin-400.woff2` | Michroma | AMD cards and CPUs | SIL OFL 1.1, `OFL-Michroma.txt` |
| `nunito-latin-700.woff2` | Nunito Bold | Intel cards and CPUs | SIL OFL 1.1, `OFL-Nunito.txt` |
| `ibm-plex-sans-latin-200.woff2` | IBM Plex Sans ExtraLight | Rackmount bezels | SIL OFL 1.1, `OFL-IBMPlexSans.txt` |

Latin subsets as published by Fontsource. Unmodified. The fonts are generic typefaces, not
vendor logos or trademarks; the lettering is plain text (product names as reported by the host).
