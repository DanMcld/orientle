# Orientle 

Look around a 360° photo, then guess the direction and distance to somewhere else. Static HTML and JavaScript, no build step.

## How it plays

- **Daily game:** seeded from the player's local date. Publishing location changes during the day can give later players a different puzzle from earlier ones.
- **Direction:** the initial bearing of the great-circle (shortest) route.
- **Score:** 5,000 if your arrow lands within 25 km, then `5000 × e^(-(miss_km - 25) / 2000)`.
- Progress is stored in the player's browser, so this is not cheat-proof.

## Credits and licences

- Photos come from Wikimedia Commons and are not stored in this repository.
- Pannellum, D3, TopoJSON and Natural Earth map data: see `vendor/LICENSES.txt`.