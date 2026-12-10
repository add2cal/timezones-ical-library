import { defineConfig, svgoOptimizer } from 'astro/config';
import type { Config } from 'svgo';
import sitemap from '@astrojs/sitemap';
import vue from '@astrojs/vue';
import icon from 'astro-icon';
import tailwindcss from '@tailwindcss/vite';
import astroExpressiveCode from 'astro-expressive-code';
import { readFile, writeFile } from 'node:fs/promises';
import { tzlib_get_ical_block, tzlib_get_timezones } from 'timezones-ical-library';

// Shared SVGO config used by the experimental svgOptimizer and astro-icon.
const svgoConfig: Config = {
  multipass: true,
  floatPrecision: 5,
  plugins: [
    {
      name: 'preset-default',
      params: {
        overrides: {
          cleanupIds: false,
          inlineStyles: false,
          mergeStyles: false,
          removeHiddenElems: false,
          convertShapeToPath: false,
          convertEllipseToCircle: false,
          convertPathData: false,
          convertTransform: {
            degPrecision: 1,
            transformPrecision: 3,
          },
          removeEmptyAttrs: false,
          removeDesc: false,
        },
      },
    },
    'convertStyleToAttrs',
    'removeRasterImages',
    'reusePaths',
    {
      name: 'removeXlink',
      params: { includeLegacy: true },
    },
    {
      name: 'prefixIds',
      params: {
        delim: '_',
        prefix: () => Math.random().toString(36).slice(2, 8),
        prefixIds: true,
        prefixClassNames: false,
      },
    },
  ],
};

// https://astro.build/config
export default defineConfig({
  site: 'https://tz.add-to-calendar-technology.com',
  output: 'static',
  trailingSlash: 'never',
  build: {
    format: 'file',
  },

  image: {
    remotePatterns: [{ protocol: 'https' }], // only allows remote images with https, see https://docs.astro.build/en/guides/images/#authorizing-remote-images for more options
    responsiveStyles: true, // set false for less convenience, but more control; https://docs.astro.build/en/reference/configuration-reference/#imageresponsivestyles
    layout: 'constrained',
    // Astro generates variants for each width in this list (plus the image's intrinsic width).
    // Defaults are [640, 750, 828, 1080, 1200, 1920]; This is our recommendation based on Tailwind defaults.
    breakpoints: [414, 576, 768, 976, 1440, 1600],
  },

  experimental: {
    // Always include svg images as components or <img> tags, never via Astro's <Image> component.
    // To auto-optimize SVGs, we use the svgo optimizer. If your svg files look strange, you might want to tweak its configuration or even disable it.
    // See https://docs.astro.build/en/reference/experimental-flags/svg-optimization/
    svgOptimizer: svgoOptimizer(svgoConfig),
  },

  vite: {
    plugins: [tailwindcss()],
  },

  integrations: [
    {
      name: 'supplemental-zone-ics',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          const names = tzlib_get_timezones();
          if (!Array.isArray(names)) throw new Error('Expected the time zone catalog as an array');
          const catalogPath = new URL('./api/zones.json', dir);
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed path in Astro's build directory
          const existingNames = new Set<string>(JSON.parse(await readFile(catalogPath, 'utf8')));
          // Emit library-only entries without changing the generated IANA files in the checkout.
          for (const zone of names) {
            if (existingNames.has(zone)) continue;
            const block = tzlib_get_ical_block(zone);
            if (!Array.isArray(block)) throw new Error(`Missing VTIMEZONE for ${zone}`);
            // eslint-disable-next-line security/detect-non-literal-fs-filename -- zones come from the bundled catalog
            await writeFile(new URL(`./api/${zone}.ics`, dir), `${block[0]}\r\n`);
          }
          names.sort((a, b) => a.localeCompare(b));
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed path in Astro's build directory
          await writeFile(catalogPath, JSON.stringify(names, null, 2));
        },
      },
    },
    vue(),
    sitemap(),
    icon({
      svgoOptions: svgoConfig,
    }),
    astroExpressiveCode({
      themes: ['github-dark', 'github-light'],
      useDarkModeMediaQuery: false,
    }),
    astroExpressiveCode(),
  ],
});
