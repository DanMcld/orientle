# Orientle 

Look at a 360° photo or a still picture, then guess the direction and distance to somewhere else. Static HTML and JavaScript, no build step.

The starting place is hidden until the player taps the lightbulb. Hints don't change the score; the share text marks those rounds with 💡 and gives the count.

The results screen uses a 3D globe (three.js), with a flat compass map as the alternative and as the fallback when 3D graphics aren't available.


## Pictures

Each location uses the first of these that it has:

| Field | Shows |
| --- | --- |
| `photo` / `photoUrl` | A 360° photosphere you can look around |
| `image` / `imageUrl` | A fixed still picture (Commons file name, or your own link) |
| `wiki` | The main picture of that English Wikipedia article, looked up when the round loads |

`wiki` pictures can change when the article is edited. To fix one in place, put its file name in `image`. Use "Check all pictures" in `admin.html` to review them.

`settings.photosphereWeight` (default 1.5) is how strongly photospheres are favoured as starting places. 1 means no preference.

## How it plays

- **Daily game:** seeded from the player's local date. Publishing location changes during the day can give later players a different puzzle from earlier ones.
- **Direction:** the initial bearing of the great-circle (shortest) route.
- **Score:** 5,000 if your arrow lands within 100 km, then `5000 × e^(-(miss_km - 100) / 5000)`.
- Progress is stored in the player's browser, so this is not cheat-proof.

## Credits and licences

- Pictures come from Wikimedia Commons (some found through Wikipedia) and are not stored in this repository. 
- Pannellum, three.js, D3, TopoJSON and Natural Earth map data: see `vendor/LICENSES.txt`.
