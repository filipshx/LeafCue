# LeafCue

Aplikacja do pielęgnacji roślin. Sam dodajesz zdjęcie i ustalasz, co ile dni podlewać i nawozić
o każdej porze roku, a LeafCue pilnuje terminów. Nie ma bazy gatunków ani gotowych porad.

## Co potrafi

- zdjęcie, miejsce i notatki dla każdej rośliny,
- osobne odstępy na wiosnę, lato, jesień i zimę (puste pole = przerwa),
- lista na dziś i na najbliższe 14 dni, odkładanie do jutra, historia,
- przypomnienia przez plik do kalendarza (`.ics`),
- działanie bez internetu i instalacja na telefonie,
- kopia zapasowa do pliku.

Pory roku zaczynają się 1 marca, 1 czerwca, 1 września i 1 grudnia. Liczy się odstęp z tej pory
roku, w której wypada termin.

## Dane i synchronizacja

Rośliny i zdjęcia są zapisywane w przeglądarce. Żeby mieć to samo na telefonie i komputerze:

1. Załóż na GitHubie **prywatne** repozytorium `leafcue-dane`.
2. Utwórz [token fine-grained](https://github.com/settings/personal-access-tokens/new) z dostępem
   tylko do tego repozytorium i uprawnieniem **Contents: Read and write**.
3. W LeafCue na każdym urządzeniu: **Ustawienia → Telefon i komputer**, wklej token i kliknij **Połącz**.

Token zostaje w przeglądarce. Nie wpisuj go do kodu ani do plików w repozytorium. Gdy ta sama
roślina zmieni się na obu urządzeniach, wygrywa późniejsza zmiana. Usunięte zdjęcia zostają
w historii prywatnego repozytorium.

## Uruchomienie na komputerze

Potrzebny jest [Node.js](https://nodejs.org). Nie trzeba nic doinstalowywać.

    npm start

Potem otwórz http://localhost:4173. Testy uruchamia `npm test`.

## Publikacja na GitHub Pages

W repozytorium: **Settings → Pages → Source: Deploy from a branch → `main`, `/ (root)` → Save**.
Po kilku minutach strona działa pod `https://filipshx.github.io/LeafCue/`.
Każdy kolejny push na `main` aktualizuje stronę.

## Gdzie co jest

| Plik | Rola |
| --- | --- |
| `js/schedule.js` | terminy i pory roku |
| `js/calendar.js` | plik `.ics` |
| `js/db.js` | zapis w przeglądarce |
| `js/backup.js` | kopia zapasowa |
| `js/sync.js` | synchronizacja przez GitHub |
| `js/app.js` | ekrany i formularz |
| `sw.js` | działanie bez internetu |
