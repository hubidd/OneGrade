# Moje karty: instalacja (ok. 10 minut, za darmo)

## 1. GitHub (na komputerze)
1. Załóż darmowe konto na github.com.
2. Utwórz nowe repozytorium, np. `karty`, ustawione jako **Public** (darmowe GitHub Pages tego wymaga).
3. Rozpakuj ZIP. Na stronie repozytorium wybierz **uploading an existing file** i przeciągnij ZAWARTOŚĆ folderu `kolekcja-kart`
   (`app`, `scripts`, `.github`, `INSTRUKCJA.md`), a potem **Commit changes**.
4. Sprawdź, czy w repozytorium jest plik `.github/workflows/update.yml`. Jeśli nie, wybierz **Add file → Create new file**,
   wpisz tę ścieżkę jako nazwę i wklej treść pliku.
5. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
6. **Actions → Ceny i publikacja → Run workflow**. Poczekaj na zielony znaczek (ok. 2 minut).

## 2. iPhone
1. Otwórz w **Safari** adres `https://TWOJ-LOGIN.github.io/karty/`.
2. **Udostępnij → Do ekranu początkowego**.
3. Otwórz ikonę „Moje karty”, włącz aparat i zezwól na dostęp.

Od razu dodawaj karty w aplikacji z ikony, nie w Safari (to dwie osobne pamięci).

## Jak skanować
- Wybierz Angielskie albo Japońskie, a całą kartę zmieść w ramce. Czytany jest numer w prawym dolnym rogu.
- Dobre światło, bez odblasków. Folię lub toploader lekko przechyl.
- Skaner rozpoznaje numer, a wersję (np. alt art) wybierasz z listy.
- Przy alt artach wybierz też właściwą pozycję Cardmarket (V.1, V.2…). Link „sprawdź” pokaże, która to karta.

## Ceny
- Trend z Cardmarket, przeliczony po kursie NBP, odświeżany raz dziennie.
- Nie są to ceny dla konkretnego stanu ani gradingu. Stan liczony jest procentem (Ustawienia), grading wpisujesz ręcznie.

## Utrzymanie
- Rób kopię: Ustawienia → Zapisz kopię do pliku.
- Po dłuższym czasie bez zmian GitHub może wyłączyć codzienne uruchamianie (dostaniesz e-mail). Włącz je w zakładce Actions.
- Jeśli akcja świeci na czerwono, skopiuj komunikat z jej logu i mi go wyślij.

Aplikacja do prywatnego użytku. Nazwy i obrazki kart należą do ich właścicieli; spis kart: github.com/buhbbl/punk-records.
