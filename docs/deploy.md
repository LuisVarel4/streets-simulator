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

To use your own domain, open the project and go to **Custom domains**.

## Variables

None are needed. The site is static: no server, no database, no API keys.

`.node-version` sets the Node version. If a build complains about Node anyway, add `NODE_VERSION` = `22.23.4` under **Settings > Variables and Secrets**.

## Files that matter here

- `public/_headers`: long caching for files whose names change with their content
- `src/pages/404.astro`: without it, Pages answers every wrong address with the home page

## Try the production version locally

```sh
npm run build
npx wrangler pages dev dist
```
