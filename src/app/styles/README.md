# CSS zones

`src/app/style.css` only imports these files. Keep that import order: it preserves the original cascade. Shared poster rules in `poster-base.css` load after the template files, matching the original palette and container order.

| Zone | File |
|---|---|
| Tokens | `tokens.css` |
| Reset, type, controls, hover, motion | `base.css` |
| IE shell, header, address, footer | `shell.css` |
| Mast, wall grid, cards, hide/restore | `wall.css` |
| Approval stamp | `stamp.css` |
| Shared poster chrome, palettes, position, container | `poster-base.css` |
| Template `print` | `poster-print.css` |
| Template `friend` | `poster-friend.css` |
| Template `pro` | `poster-pro.css` |
| Template `alert` | `poster-alert.css` |
| Template `time` | `poster-time.css` |
| Template `cars` | `poster-cars.css` |
| Template `job` | `poster-job.css` |
| Template `paper` | `poster-paper.css` |
| Template `delivery` | `poster-delivery.css` |
| Template `lots` | `poster-lots.css` |
| Template `course` | `poster-course.css` |
| Template `txt` | `poster-txt.css` |
| Template `photo` | `poster-photo.css` |
| Template `dialog` | `poster-dialog.css` |
| Panels, forms, detail, search, profile | `forms.css` |
| Empty wall dialogs | `empty.css` |
| Editor, catalog, dialog | `editor.css` |
| Admin tables | `admin.css` |
| Mobile shell (980 / 740) | `mobile-shell.css` |
| Mobile wall, stamp, card stack (980 / 740) | `mobile-wall.css` |
| Mobile editor (1020 / 740) | `mobile-editor.css` |
| Mobile panels and tap targets (740) | `mobile-forms.css` |
| Mobile admin | `mobile-admin.css` |

Admin screens still use the shared panel and form rules. Put admin-only mobile rules in `mobile-admin.css`.

Two template rules are repeated or tightened so they still win after `poster-base.css`: `.score small { margin: 0; }` and `.t-cars .content > .picture`.
