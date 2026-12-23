# Music sheet manager
We are going to build a website that allows me to manage my music sheets for the piano.
Scores will be organized by Composer, so the main page will show a list of composers.
Music sheets will have some metadata (composer, collection) and will be displayed using this structure:
```
Bach                              # Composer
  |-- Well Tempered Klavier       # Collection / Album
      |-- Prelude n 1             # Single music sheets
      |-- Prelude n 2
      Büchlein für Anna Magdalena # Single music sheet
Beethoven
  |-- Piano Sonatas
      |-- Sonata n 4
      |-- Sonata n 14
```

Collection is optional as I might want to upload a PDF that is not splitted into singular pieces.
After music pieces are uploaded on a desktop device, the main use will happen at the piano. After selecting the piece I want to play on my tablet, reader mode will start: a tap on the right half will go to the next page, tap on the left on the previous. From here I can also enter edit mode: in edit mode I will have access to tools to modify the score with my tablet: a pen, a highlighter and an eraser. Durin modification only the stylus from my tablet will be used as input to write, highlight or erase. hands will be used to move around the score (pinch zoom, move around). Every annotation will be saved as a overlay on top of the original document in the DB. I use a tablet from samsung that has a pen with a button. If you can manage to use that API I would like to keep consistent with samsung and when the button is pressed, the eraser is automatically selected.

In reader mode the score should have a button to start full screen where I only see the score. Tapping on the top 6th of the screen should not change page, but rather open an overlay transparent banner menu with a back button to bring us back to piece selection, and an edit mode button. once in edit mode, the banner will show the editing tools and a save button as well as undo button.

## Technical Requirements:
The stack will include:
- Frontend: use modern framework that allows us to split the page into multiple files with reusable components.
- Backend: API written in FastAPI
- DB: a postgres database

Users cannot register, instead we will read them from a htpwd file.

## Use Case
- it is intended for personal use, but multiple users should be supported.
- it will be mainly used on a tablet while on the piano, scores will be mainly added on a desktop computer.
 
## Design
Tt should not look like any other ai generated web application. By that I mean the usual squared design with a sidebar on the left. it should be music/piano themed with a warm color palette that is soothing to the eye since it's going to be used to read music. It should be minimalistic enough to avoid clutter, but keep maintain functionalities.

