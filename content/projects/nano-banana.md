Nano Banana is an image editor laid out as a canvas instead of a chat. Every picture and every prompt is a box, and you connect them to say what should happen.

## One picture leads to the next

```mermaid
flowchart TD
accTitle: An example canvas
accDescr: Two pictures are connected to one prompt, which makes a new picture. A second prompt turns that into another one.
A[Your photo] --> C["Prompt: try on this jacket"]
B[A jacket] --> C
C --> D[New picture]
D --> E["Prompt: make it snow"]
E --> F[Another picture]
```

You can start from words alone, change a photo, or connect several pictures to one prompt to combine them. Each prompt puts its result in a new box, so you can go back to an earlier step and take it somewhere else.

## Prompts you don't have to write

Type `/` for ready-made ones. `/film` gives a photo a Fujifilm look, `/retouch` tidies up a portrait, `/remove` takes something out and `/weather` changes the season or the time of day.

## Bring your own key

It runs in the browser with your own Gemini key, which is only kept in memory until you close or reload the tab. Your pictures go straight from there to Google.
