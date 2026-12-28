# Deploying to Cloudflare Pages

Cloudflare builds the site and publishes it every time `main` is pushed. Other branches get a preview address of their own.

## Set up, once

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Workers & Pages** and choose **Create application**.
2. At the bottom of the page, take the **Pages** link (**Get started** or **Continue to Pages**), then **Import an existing Git repository**.
3. Connect GitHub, give Cloudflare access to this repository, select it and choose **Begin setup**.
4. Fill in the build settings:

   | Setting | Value |
   |---|---|
   | Production branch | `main` |
   | Framework preset | Astro |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | leave empty |
   | Environment variables | none |

5. Choose **Save and Deploy**. The site appears at `https://<project-name>.pages.dev`.

To use your own domain, open the project and go to **Custom domains**. Then add `SITE_URL` (see below) and deploy again.

Chat apps remember link previews. If one looks old after a change, refresh it with the [LinkedIn](https://www.linkedin.com/post-inspector/) or [Facebook](https://developers.facebook.com/tools/debug/) tool.

## Variables

None are required. The site is static: no server, no database, no API keys.

| Variable | When to add it | Example |
|---|---|---|
| `SITE_URL` | Once the site has its own domain, so shared links and search engines use it. Without it, the `pages.dev` address is used. | `https://streets.example.com` |

`.node-version` sets the Node version. If a build complains about Node anyway, add `NODE_VERSION` = `22.23.4` under **Settings > Variables and Secrets**.

## Google Search

1. Open [Search Console](https://search.google.com/search-console). If the main domain is already there as a **Domain** property, it covers this site too. Otherwise add one and create the TXT record it asks for in Cloudflare, under **DNS**.
2. Open **Sitemaps**, enter `https://<your address>/sitemap.xml` and submit it.
3. Paste the home page address in the search box at the top and choose **Request indexing**. Do the same for `/simulator/`, `/en/` and `/en/simulator/`.

The addresses in the sitemap come from `SITE_URL`, so set that first. New sites can take from days to several weeks to appear.

## Files that matter here

- `public/_headers`: long caching for files whose names change with their content
- `public/_redirects`: sends the old `/es/` addresses to the root, now that Spanish is the default
- `public/og/`: the pictures shown when a link is shared. Redraw them with `npm run og`; their address changes with the picture
- `src/pages/sitemap.xml.ts` and `robots.txt.ts`: tell search engines which pages exist
- `public/favicon.*` and `public/img/small/`: icon formats and phone-sized pictures. Redraw them with `npm run sizes`
- `src/pages/404.astro`: without it, Pages answers every wrong address with the home page

## Try the production version locally

```sh
npm run build
npx wrangler pages dev dist
```
