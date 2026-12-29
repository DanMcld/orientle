# Orientle 🧭

Look around a 360° photo, then guess the direction and distance to somewhere else. Static HTML and JavaScript, no build step.

## Deploy to GitHub Pages

1. Create a repository and upload everything in this folder to its root (including `.nojekyll`).
2. Go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`.
3. The game appears at `https://<username>.github.io/<repo>/`, and the admin page at `.../admin.html`.

Then open `admin.html` and press **Check all photos**.

## Hints and the results globe

The starting place is hidden until the player presses **Show hint**. Hints don't change the score; the share text marks those rounds with 💡 and gives the count.

The results screen uses a 3D globe (three.js), with a flat compass map as the alternative and as the fallback when 3D graphics aren't available.

## Appearance

Dark by default, with a light mode button in the header. Colours are the variables at the top of `css/style.css`.

## Run locally

    python3 -m http.server 8000

Open http://localhost:8000. Opening `index.html` directly from disk will not work.

## Manage locations

Use `admin.html` to add, edit, switch off or delete places. Press **Download locations.json**, replace `data/locations.json` in the repository, and commit.

The admin page is public but cannot change your site: publishing needs your GitHub login.

Places with a photo can be starting points; every enabled place can be a destination.

**Finding photos:** search [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:360%C2%B0_panoramas) for 360° panoramas and paste the file page link into the admin page. Use 2:1 (full sphere) images where possible; wider 360° strips also work.

## How it plays

- **Daily game:** seeded from the player's local date. Publishing location changes during the day can give later players a different puzzle from earlier ones.
- **Direction:** the initial bearing of the great-circle (shortest) route.
- **Score:** 5,000 if your arrow lands within 25 km, then `5000 × e^(-(miss_km - 25) / 2000)`.
- Progress is stored in the player's browser, so this is not cheat-proof.

## Credits and licences

- Photos come from Wikimedia Commons and are not stored in this repository. Each has its own licence; several kinds (such as CC BY and CC BY-SA) require attribution, so the game shows the author and licence under the photo. Keep that line.
- Pannellum, three.js, D3, TopoJSON and Natural Earth map data: see `vendor/LICENSES.txt`.

## Updating the site

Upload every file, including the `js`, `css` and `vendor` folders. After changing anything in `js/` or `css/`, raise the `?v=` number in `index.html` and `admin.html` so browsers don't keep using an old copy.
