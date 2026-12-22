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

## Dane

Rośliny i zdjęcia są zapisywane tylko w Twojej przeglądarce. Nie trafiają na GitHub ani na żaden
serwer i nie synchronizują się między urządzeniami. Do przenoszenia służy kopia zapasowa
w Ustawieniach. Nie dodawaj pliku kopii do repozytorium.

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
| `js/app.js` | ekrany i formularz |
| `sw.js` | działanie bez internetu |
