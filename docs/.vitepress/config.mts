import type { HeadConfig, PageData, UserConfig } from 'vitepress'
import { unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CSS_ID, generateCSS } from '@maz-ui/themes/utils'
import { MazUiIcons } from '@maz-ui/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, postcssIsolateStyles } from 'vitepress'
import llmstxt from 'vitepress-plugin-llms'
import packageJson from '../../packages/relizy/package.json' with { type: 'json' }
import typedocSidebar from '../src/typedoc/typedoc-sidebar.json' with { type: 'json' }
import { writeAgentSkills, writeAiCatalog } from './agents'
import { relizyTheme } from './theme/preset'

const SITE_URL = 'https://relizy.dev'
const CLI_COMMAND_PAGE = /^(?:cli\/(?!commands\.md)[\w-]+|commitlint\/cli)\.md$/
const isProduction = process.env.CF_PAGES_BRANCH === 'main' || !process.env.CF_PAGES

// Kept out of the search engines: the 404 page, which also answers with a 200 at /404, and the
// typedoc reference, generated without descriptions and covered by the pages of the API section
function getIndexingTag(pageData: PageData, url: string): HeadConfig {
  return pageData.isNotFound || pageData.relativePath.startsWith('typedoc/')
    ? [
        'meta',
        { name: 'robots', content: 'noindex' },
      ]
    : [
        'link',
        { rel: 'canonical', href: url },
      ]
}

// https://vitepress.dev/reference/site-config
// One definition per section, shared by the nav and the sidebar
const guideSidebar = [
  {
    text: 'Introduction',
    items: [
      { text: 'What is Relizy?', link: '/guide/what-is-relizy' },
      { text: 'Getting Started', link: '/guide/getting-started' },
      { text: 'Private Projects & Apps', link: '/guide/private-projects' },
      { text: 'Migrating from v1', link: '/guide/migration-v2' },
    ],
  },
  {
    text: 'Core Concepts',
    items: [
      { text: 'Version Modes', link: '/guide/version-modes' },
      { text: 'Version Groups', link: '/guide/version-groups' },
      { text: 'Dependency Management', link: '/guide/dependency-management' },
      { text: 'Changelog Generation', link: '/guide/changelog' },
      { text: 'Semver Convention', link: '/guide/semver-convention' },
      { text: 'Prereleases & Canary', link: '/guide/prereleases' },
      { text: 'Rewritten Tags & Rebases', link: '/guide/rewritten-tags' },
      { text: 'Moving & Renaming Packages', link: '/guide/moved-packages' },
    ],
  },
  {
    text: 'CI/CD',
    items: [
      { text: 'Release from CI', link: '/guide/ci-cd' },
      { text: 'GitHub Actions', link: '/guide/github-actions' },
      { text: 'GitLab CI', link: '/guide/gitlab-ci' },
      { text: 'Release Progress', link: '/guide/release-progress' },
      { text: 'Resume a Release', link: '/guide/resume-a-release' },
      { text: 'Merge Preview', link: '/guide/merge-preview' },
      { text: 'Branch Sync', link: '/guide/branch-sync' },
      { text: 'Trusted Publishing (OIDC)', link: '/guide/trusted-publishing' },
      { text: 'Staged Publishing', link: '/guide/staged-publishing' },
      { text: 'Moving off npm Tokens', link: '/guide/npm-token-migration' },
    ],
  },
  {
    text: 'Integrations',
    items: [
      { text: 'PR Comments', link: '/guide/pr-comment' },
      { text: 'Social Media (Twitter, Slack)', link: '/guide/social-media' },
      { text: 'Release Notes', link: '/guide/release-notes' },
      { text: 'AI-Enhanced Changelogs', link: '/guide/ai-changelog' },
      { text: 'AI Agents (MCP)', link: '/guide/ai-agents' },
    ],
  },
  {
    text: 'Contributing',
    items: [
      { text: 'Contributing Guide', link: '/guide/contributing' },
    ],
  },
]

const configSidebar = [
  {
    text: 'Configuration',
    items: [
      { text: 'Overview', link: '/config/overview' },
      { text: 'Release', link: '/config/release' },
      { text: 'Monorepo', link: '/config/monorepo' },
      { text: 'Bump', link: '/config/bump' },
      { text: 'Changelog', link: '/config/changelog' },
      { text: 'Release Notes', link: '/config/release-notes' },
      { text: 'Publish', link: '/config/publish' },
      { text: 'Profiles', link: '/config/profiles' },
      { text: 'Templates', link: '/config/commit-templates' },
      { text: 'Hooks', link: '/config/hooks' },
      { text: 'AI', link: '/config/ai' },
      { text: 'Social', link: '/config/social' },
      { text: 'PR Comment', link: '/config/pr-comment' },
      { text: 'Merge Preview', link: '/config/merge-preview' },
      { text: 'Sync', link: '/config/sync' },
    ],
  },
]

const cliSidebar = [
  {
    text: 'CLI Reference',
    items: [
      { text: 'Overview', link: '/cli/commands' },
      { text: 'init', link: '/cli/init' },
      { text: 'release', link: '/cli/release' },
      { text: 'bump', link: '/cli/bump' },
      { text: 'changelog', link: '/cli/changelog' },
      { text: 'release-notes', link: '/cli/release-notes' },
      { text: 'publish', link: '/cli/publish' },
      { text: 'provider-release', link: '/cli/provider-release' },
      { text: 'stage', link: '/cli/stage' },
      { text: 'trust', link: '/cli/trust' },
      { text: 'social', link: '/cli/social' },
      { text: 'sync', link: '/cli/sync' },
      { text: 'pr-comment', link: '/cli/pr-comment' },
      { text: 'merge-preview', link: '/cli/merge-preview' },
      { text: 'commitlint', link: '/commitlint/cli' },
      { text: 'mcp', link: '/cli/mcp' },
    ],
  },
]

const commitlintSidebar = [
  {
    text: 'Commit Linting',
    items: [
      { text: 'Introduction', link: '/commitlint/' },
      { text: 'Rules', link: '/commitlint/rules' },
      { text: 'Custom Rules', link: '/commitlint/custom-rules' },
      { text: 'Configuration', link: '/commitlint/config' },
      { text: 'CLI', link: '/commitlint/cli' },
      { text: 'Migrating from commitlint', link: '/commitlint/migration' },
    ],
  },
]

const apiSidebar = [
  {
    text: 'Programmatic API',
    items: [
      { text: 'Overview', link: '/api/usage' },
      { text: 'release()', link: '/api/release' },
      { text: 'bump()', link: '/api/bump' },
      { text: 'changelog()', link: '/api/changelog' },
      { text: 'releaseNotes()', link: '/api/release-notes' },
      { text: 'publish()', link: '/api/publish' },
      { text: 'providerRelease()', link: '/api/provider-release' },
      { text: 'social()', link: '/api/social' },
      { text: 'stage()', link: '/api/stage' },
      { text: 'trust()', link: '/api/trust' },
      { text: 'sync()', link: '/api/sync' },
      { text: 'prComment()', link: '/api/pr-comment' },
      { text: 'mergePreview()', link: '/api/merge-preview' },
      { text: 'commitlint()', link: '/api/commitlint' },
      { text: 'loadRelizyConfig()', link: '/api/load-relizy-config' },
      { text: 'previewRelease()', link: '/api/preview-release' },
      { text: 'getConfigOptions()', link: '/api/config-options' },
      { text: 'checkMigration()', link: '/api/check-migration' },
      { text: 'Progress events', link: '/api/progress-events' },
    ],
  },
]

// The section of a page in its breadcrumbs links to the first page of the section: /guide, /config... do not exist
const breadcrumbSections: Record<string, { name: string, link: string }> = {
  guide: { name: 'Guide', link: guideSidebar[0]!.items[0]!.link },
  config: { name: 'Config', link: configSidebar[0]!.items[0]!.link },
  cli: { name: 'CLI', link: cliSidebar[0]!.items[0]!.link },
  commitlint: { name: 'Commitlint', link: commitlintSidebar[0]!.items[0]!.link },
  api: { name: 'API', link: apiSidebar[0]!.items[0]!.link },
}

function getBreadcrumbList(url: string, title: string): HeadConfig {
  const path = url.slice(SITE_URL.length)
  const section = breadcrumbSections[path.split('/')[1]!]
  const breadcrumbs = [
    { name: 'Home', url: SITE_URL },
  ]

  if (section && section.link !== path) {
    breadcrumbs.push({ name: section.name, url: `${SITE_URL}${section.link}` })
  }

  breadcrumbs.push({ name: title, url })

  return [
    'script',
    { type: 'application/ld+json' },
    JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      'itemListElement': breadcrumbs.map((crumb, i) => ({
        '@type': 'ListItem',
        'position': i + 1,
        'name': crumb.name,
        'item': crumb.url,
      })),
    }),
  ]
}

export default defineConfig({
  srcDir: 'src',
  lang: 'en-US',

  title: 'Seamless and automated release manager',
  titleTemplate: ':title | Relizy',
  description: 'Seamless and automated release manager with elegant changelog generation based on Conventional Commits, supporting both monorepos and single packages. Handles version bumping, changelog generation, Git tagging, and publishing to npm, GitHub & GitLab effortlessly.',

  head: [
    // The CSS of the maz-ui preset in the static pages, see `relizyTheme`
    [
      'style',
      { id: CSS_ID },
      generateCSS(relizyTheme.preset, {
        mode: 'both',
        darkSelectorStrategy: relizyTheme.darkModeStrategy,
        darkClass: 'dark',
        lightClass: 'light',
      }),
    ],
    [
      'meta',
      { name: 'author', content: 'Loïc Mazuel' },
    ],
    [
      'meta',
      {
        name: 'robots',
        content: isProduction ? 'index, follow' : 'noindex, nofollow',
      },
    ],
    [
      'meta',
      { name: 'theme-color', content: '#8b5cf6' },
    ],
    [
      'meta',
      { property: 'og:image', content: `${SITE_URL}/relizy-illustration.jpeg` },
    ],
    [
      'meta',
      { property: 'og:image:width', content: '1200' },
    ],
    [
      'meta',
      { property: 'og:image:height', content: '630' },
    ],
    [
      'meta',
      { property: 'og:locale', content: 'en_US' },
    ],
    [
      'meta',
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    [
      'meta',
      { name: 'twitter:image', content: `${SITE_URL}/relizy-illustration.jpeg` },
    ],
    [
      'meta',
      { name: 'twitter:site', content: '@mazeel' },
    ],
    [
      'meta',
      { name: 'twitter:creator', content: '@mazeel' },
    ],
    [
      'link',
      { rel: 'icon', type: 'image/svg+xml', href: `${SITE_URL}/logo.svg` },
    ],
    [
      'script',
      { type: 'application/ld+json' },
      JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        'name': 'Relizy',
        'url': SITE_URL,
        'description': 'Seamless and automated release manager for monorepos and single packages',
        'author': {
          '@type': 'Person',
          'name': 'Loïc Mazuel',
          'url': 'https://www.loicmazuel.com/',
          'sameAs': ['https://github.com/LouisMazel'],
        },
      }),
    ],
    [
      'script',
      { type: 'application/ld+json' },
      JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        'name': 'Relizy',
        'applicationCategory': 'DeveloperApplication',
        'operatingSystem': 'Cross-platform',
        'url': SITE_URL,
        'downloadUrl': 'https://www.npmjs.com/package/relizy',
        'softwareVersion': packageJson.version,
        'license': 'https://opensource.org/licenses/MIT',
        'sameAs': ['https://github.com/LouisMazel/relizy', 'https://www.npmjs.com/package/relizy'],
        'offers': {
          '@type': 'Offer',
          'price': '0',
          'priceCurrency': 'USD',
        },
        'author': {
          '@type': 'Person',
          'name': 'Loïc Mazuel',
          'url': 'https://www.loicmazuel.com/',
        },
      }),
    ],
  ],

  appearance: true,
  lastUpdated: true,
  cleanUrls: true,
  ignoreDeadLinks: false,

  markdown: {
    theme: {
      light: 'github-light',
      dark: 'github-dark',
    },
    lineNumbers: false,
  },

  sitemap: {
    hostname: 'https://relizy.dev',
    transformItems: (items) => {
      // add new items or modify/filter existing items
      const modifyItems: typeof items = []

      for (const item of items) {
        if (item.url.includes('404') || item.url.startsWith('typedoc')) {
          continue
        }

        const url = item.url === 'index'
          ? ''
          : item.url

        modifyItems.push({ ...item, url })
      }

      return modifyItems
    },
  },

  transformPageData: (pageData) => {
    // The pages of the commands are titled after the command: "relizy bump command", not "bump"
    if (CLI_COMMAND_PAGE.test(pageData.relativePath)) {
      pageData.titleTemplate = 'relizy :title command | Relizy'
    }
  },

  transformHead: ({ siteData, pageData, title, description }) => {
    const currentTitle = title ?? pageData.title ?? pageData.frontmatter.title ?? siteData.title
    // metaDescription: a shorter description for the search results, the page and llms.txt keep the full one
    const currentDescription = pageData.frontmatter.metaDescription ?? description ?? pageData.frontmatter.description ?? pageData.description ?? siteData.description

    const slug = pageData.relativePath.replace('.md', '')
    // commitlint/index.md is served at /commitlint/, index.md at /
    const currentUrl = `${SITE_URL}/${slug.replace(/(^|\/)index$/, '$1')}`
    const isArticle = pageData.relativePath !== 'index.md'
    const lastUpdatedISO = pageData.lastUpdated
      ? new Date(pageData.lastUpdated).toISOString()
      : new Date().toISOString()

    const pageHead: HeadConfig[] = [
      [
        'meta',
        { property: 'og:site_name', content: 'Relizy' },
      ],
      [
        'meta',
        { property: 'og:title', content: currentTitle },
      ],
      [
        'meta',
        { property: 'og:url', content: currentUrl },
      ],
      [
        'meta',
        {
          property: 'og:type',
          content: isArticle ? 'article' : 'website',
        },
      ],
      [
        'meta',
        { name: 'description', content: currentDescription },
      ],
      [
        'meta',
        { property: 'og:description', content: currentDescription },
      ],
      [
        'meta',
        { property: 'og:image', content: `${SITE_URL}/relizy-illustration.jpeg` },
      ],
      [
        'meta',
        { property: 'og:image:alt', content: currentDescription },
      ],
      [
        'meta',
        { name: 'twitter:title', content: currentTitle },
      ],
      [
        'meta',
        { name: 'twitter:description', content: currentDescription },
      ],
      [
        'meta',
        { name: 'twitter:image', content: `${SITE_URL}/relizy-illustration.jpeg` },
      ],
      [
        'meta',
        { name: 'twitter:image:alt', content: currentDescription },
      ],
    ]

    pageHead.push(getIndexingTag(pageData, currentUrl))

    if (isArticle) {
      pageHead.push(
        [
          'meta',
          { property: 'article:modified_time', content: lastUpdatedISO },
        ],
        [
          'meta',
          { property: 'article:author', content: 'Loïc Mazuel' },
        ],
      )
    }

    // Add keywords from frontmatter
    if (pageData.frontmatter.keywords) {
      const keywords = typeof pageData.frontmatter.keywords === 'string'
        ? pageData.frontmatter.keywords
        : Array.isArray(pageData.frontmatter.keywords)
          ? pageData.frontmatter.keywords.join(', ')
          : ''
      if (keywords) {
        pageHead.push([
          'meta',
          { name: 'keywords', content: keywords },
        ])
      }
    }

    // Add article category
    if (pageData.frontmatter.category) {
      pageHead.push([
        'meta',
        { property: 'article:section', content: pageData.frontmatter.category },
      ])
    }

    // Add article tags
    if (pageData.frontmatter.tags && Array.isArray(pageData.frontmatter.tags)) {
      for (const tag of pageData.frontmatter.tags) {
        pageHead.push([
          'meta',
          { property: 'article:tag', content: tag },
        ])
      }
    }

    // Add JSON-LD BreadcrumbList for article pages
    if (isArticle) {
      pageHead.push(getBreadcrumbList(currentUrl, pageData.title))
    }

    return pageHead
  },

  themeConfig: {
    siteTitle: 'Relizy',
    logo: { src: '/logo.svg', alt: 'Relizy logo' },

    search: {
      provider: 'local' as const,
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/LouisMazel/relizy' },
      { icon: 'npm', link: 'https://www.npmjs.com/package/relizy' },
    ],

    // footer: {
    //   message: 'Released under the MIT License.',
    //   copyright: 'Made by LouisMazel with ❤️',
    // },

    nav: [
      { text: 'Guide', items: guideSidebar },
      { text: 'Config', items: configSidebar[0]!.items },
      { text: 'CLI', items: cliSidebar[0]!.items },
      { text: 'Commitlint', items: commitlintSidebar[0]!.items },
      { text: 'API', items: apiSidebar[0]!.items },
      {
        text: `v${packageJson.version}`,
        items: [
          { text: 'Changelog', link: '/changelog' },
          { text: 'Migrating from v1', link: '/guide/migration-v2' },
          { text: 'Contributing', link: '/guide/contributing' },
        ],
      },
      { text: 'TypeDoc', items: typedocSidebar },
    ],

    sidebar: {
      '/guide/': guideSidebar,
      '/cli/': cliSidebar,
      '/commitlint/': commitlintSidebar,
      '/api/': apiSidebar,
      '/config/': configSidebar,
    },

    editLink: {
      pattern: 'https://github.com/LouisMazel/relizy/edit/main/docs/src/:path',
      text: 'Edit this page on GitHub',
    },
  },

  buildEnd: ({ outDir }) => {
    writeAgentSkills(outDir, SITE_URL)
    writeAiCatalog(outDir, SITE_URL)

    if (isProduction) {
      return
    }

    // Overwrite robots.txt to block all crawlers on preview deployments
    writeFileSync(resolve(outDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n')

    // Remove sitemap to avoid indexing preview URLs
    try {
      unlinkSync(resolve(outDir, 'sitemap.xml'))
    }
    catch {}
  },

  vite: {
    // The utilities of the custom pages (the homepage), see theme/tailwind.css
    plugins: [
      tailwindcss(),
      // llms.txt, llms-full.txt and a .md file per page, read by the AI assistants
      llmstxt({ title: 'Relizy', domain: SITE_URL }),
      // The icons by name (`icon="x-mark"`), with the logos of theme/icons
      MazUiIcons({
        dir: resolve(import.meta.dirname, 'theme/icons'),
        dts: resolve(import.meta.dirname, 'theme/maz-icons.d.ts'),
      }),
    ],
    optimizeDeps: {
      exclude: ['@maz-ui/icons'],
      include: ['@maz-ui/themes/**/*', '@maz-ui/translations'],
    },
    build: {
      target: 'esnext',
      minify: 'esbuild',
    },
    css: {
      postcss: {
        plugins: [
          postcssIsolateStyles({
            includeFiles: [/vp-doc\.css/],
          }) as any,
        ],
      },
    },
    ssr: {
      noExternal: ['maz-ui'],
    },
  },
} satisfies UserConfig<NoInfer<any>>)
