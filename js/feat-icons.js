/* Cheevio: a picture for each of Cheevio's own achievements (the ?achievements page and the unlock toasts).
   All drawn for Cheevio: no outside images. Two kinds:
   - LINE: simple 24×24 line icons, shared by the everyday achievements (FEAT_LINE says which);
   - DRAWN: 32×32 drawings for the achievements that nod to a show, film or game, in two tones:
     class "a" is a soft tinted fill, class "s" a solid one (css/styles.css, .feat-art).
   Hidden achievements show the "question" icon until they are unlocked (js/app.js, featIcon). */
(() => {
  const LINE = {
    // The level milestones (level-5 … level-500): the progress ring, most of it full, and an arrow up.
    "level": "<circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"40 13.4\" transform=\"rotate(-90 12 12)\"/><path d=\"M12 15.5V9m0 0-3 3m3-3 3 3\"/>",
    // The flame's own (js/flame-life.js).
    "wink-wink": "<path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\"/><path d=\"M9.6 14.6v.9\" stroke-width=\"2.2\"/><path d=\"M13 15.1h2.2M10.4 17.8c1 .8 2.2.8 3.2 0\"/>",
    "rise-and-shine": "<g transform=\"translate(2.4 5) scale(.8)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\" fill=\"currentColor\" fill-opacity=\".3\"/><path d=\"M9.8 14.8v.8M14.2 14.8v.8\" stroke-width=\"2.4\"/></g><path d=\"M12 1.8v2M4.6 4.2l1.4 1.5M19.4 4.2L18 5.7M1.8 11h2M20.2 11h2\"/>",
    "handle-with-care": "<g transform=\"translate(4.2 -.6) scale(.65)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\" fill=\"currentColor\" fill-opacity=\".3\"/></g><path d=\"M2.5 16.5h3l3 1.8h4a1.5 1.5 0 0 1 0 3H9M13.8 19.4l5-2.6a1.5 1.5 0 0 1 1.6 2.5l-5.6 3.2H8l-2.5-1h-3\"/>",
    "old-flame": "<path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\"/><path d=\"M12 18.6s-2.9-1.6-2.9-3.5a1.4 1.4 0 0 1 2.9-.6 1.4 1.4 0 0 1 2.9.6c0 1.9-2.9 3.5-2.9 3.5z\" fill=\"currentColor\" stroke=\"none\"/>",
    "fus-ro-dah": "<g transform=\"translate(8.500 1.500) rotate(24 8 12) scale(.8)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\" fill=\"currentColor\" fill-opacity=\".3\"/></g><path d=\"M2.500 8.500c1.300 2.300 1.300 4.700 0 7M5.500 6.500c2 3.600 2 7.400 0 11\"/>",
    "under-pressure": "<path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\"/><path d=\"M9.800 15v.8M14.200 15v.8\" stroke-width=\"2.200\"/><path d=\"M10.500 18.500c1-.8 2-.8 3 0\"/><path d=\"M4 5.500c1 1.400 1.500 2.100 1.500 2.900a1.500 1.500 0 0 1-3 0c0-.8.5-1.500 1.500-2.900zM20 3.500c1 1.400 1.500 2.100 1.500 2.900a1.500 1.500 0 0 1-3 0c0-.8.5-1.500 1.500-2.900z\" fill=\"currentColor\" stroke=\"none\"/>",
    "lights-out": "<g transform=\"translate(23.500 4.500) rotate(90) scale(.88)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\"/><path d=\"M8.800 13.800l1.800 1.800M10.600 13.800l-1.800 1.800M13.400 13.800l1.800 1.800M15.200 13.800l-1.800 1.800\"/></g><path d=\"M2.500 21.500h19\"/>",
    "fireborn": "<g transform=\"translate(3 2.200) scale(.75)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\" fill=\"currentColor\" fill-opacity=\".3\"/></g><path d=\"M6.500 17.500C3 16.500 1.500 13 2 8c1.300 1.500 2.500 2.200 4 2.500M17.500 17.500c3.500-1 5-4.500 4.500-9.500-1.300 1.500-2.500 2.200-4 2.500M8 21.500h8\"/>",
    // A pet rock with a little face, on the ground: the friend of everyone with nothing to do (You Bored?).
    // Zero to Hero: a line climbing to a star. Hall of Fame: a message with a pin. Mixed Feelings: half happy, half sad.
    // Next Door: two houses side by side, a heart between them.
    "zero-to-hero": "<path d=\"M3 3.5v17h17.5\"/><path d=\"M6 17.5l3.5-1 3-3.5 2.5-4.5\"/><path d=\"M18 3l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z\" fill=\"currentColor\" fill-opacity=\".3\"/>",
    "hall-of-fame": "<path d=\"M4 6h12.5A1.5 1.5 0 0 1 18 7.5v7a1.5 1.5 0 0 1-1.5 1.5H10l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 6z\"/><path d=\"M6 10h7M6 12.8h4.5\"/><path d=\"M17.5 1.8h4l-.7 3.2 2 2h-6.6l2-2z\" fill=\"currentColor\" fill-opacity=\".3\"/><path d=\"M19.5 7v3\"/>",
    "mixed-feelings": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 3v18\" stroke-dasharray=\"1.5 1.8\"/><path d=\"M7.3 9.8c.6-.8 1.6-.8 2.2 0\"/><path d=\"M15.5 9.5h.01\"/><path d=\"M7 14.5c1.2 1.3 3 1.8 5 1.5\"/><path d=\"M12 16.3c1.4-.2 2.8.2 4.5 1\"/>",
    "next-door": "<path d=\"M2 11l4.5-4 4.5 4v9H2z\"/><path d=\"M5 20v-4h3v4\"/><path d=\"M13 11l4.5-4 4.5 4v9h-9z\"/><path d=\"M16 20v-4h3v4\"/><path d=\"M12 4.5s-1.3-.8-1.3-1.7a.7.7 0 0 1 1.3-.4.7.7 0 0 1 1.3.4c0 .9-1.3 1.7-1.3 1.7z\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M1 21.5h22\"/>",
    // Overkill: a gauge pushed past its top. Return Address: a letter, answered. What Did You Think…: the "don't" key.
    "overkill": "<path d=\"M3.5 17a8.5 8.5 0 0 1 17 0\"/><path d=\"M12 17l7-6.5\"/><circle cx=\"12\" cy=\"17\" r=\"1.3\" fill=\"currentColor\"/><path d=\"M5.5 11.5l1 .8M12 8.5v1.3M18.5 11.5l-1 .8\"/><path d=\"M19.5 7.5l1.5-1.5M21 10.5h1.8M17.5 5l.6-1.8\"/><path d=\"M3 20.5h18\"/>",
    "return-address": "<rect x=\"2.5\" y=\"6\" width=\"15\" height=\"11\" rx=\"1.5\"/><path d=\"M3 7l7 5.5L17 7\"/><path d=\"M21.5 13.5v3a3 3 0 0 1-3 3H12M14.5 17l-2.5 2.5 2.5 2.5\"/>",
    "dont-press": "<rect x=\"5\" y=\"3.5\" width=\"14\" height=\"14\" rx=\"3\"/><path d=\"M5.5 14.5h13\" opacity=\".6\"/><path d=\"M12 7v4.2M12 13.2v.01\" stroke-width=\"2.2\"/><path d=\"M3 21h18\"/>",
    "bored": "<path d=\"M4.2 18.5c-.8-3.5 1.5-8 5.5-9.5 3.5-1.3 7.5-.6 9.4 2.2 1.8 2.6 1.6 5.6.5 7.3z\"/><path d=\"M2.5 18.5h19\"/><path d=\"M10 13.4h.01M14.6 13.4h.01\"/><path d=\"M11 15.9h2.6\"/>",
    "new-phone": "<rect x=\"7.5\" y=\"2.5\" width=\"9\" height=\"19\" rx=\"2\"/><path d=\"M11 18.5h2\"/><path d=\"M3 10.5a4.5 4.5 0 0 1 3-4.2M2.8 6.3l3.2 0 0 3.2\"/><path d=\"M21 13.5a4.5 4.5 0 0 1-3 4.2M21.2 17.7l-3.2 0 0-3.2\"/>",
    "its-really-me": "<path d=\"M12 2.5l2.4 1.7 2.9-.1.9 2.8 2.3 1.8-.9 2.8.9 2.8-2.3 1.8-.9 2.8-2.9-.1L12 21.5l-2.4-1.7-2.9.1-.9-2.8-2.3-1.8.9-2.8-.9-2.8 2.3-1.8.9-2.8 2.9.1z\"/><path d=\"M8.5 12l2.5 2.5 4.5-5\"/>",
    "fan-mail": "<rect x=\"2.5\" y=\"7\" width=\"15\" height=\"11\" rx=\"1.5\"/><path d=\"M3 8l7 5.5L17 8\"/><path d=\"M19.5 7.2s-2.5-1.4-2.5-3.1a1.2 1.2 0 0 1 2.5-.6 1.2 1.2 0 0 1 2.5.6c0 1.7-2.5 3.1-2.5 3.1z\" fill=\"currentColor\" stroke=\"none\"/>",
    "trophy-cabinet": "<rect x=\"3\" y=\"2.5\" width=\"18\" height=\"19\" rx=\"1.5\"/><path d=\"M3 12h18\"/><path d=\"M6 5.5h3v1.5a1.5 1.5 0 0 1-3 0zM7.5 8.5V10M6.5 10h2\"/><path d=\"M15 5.5h3v1.5a1.5 1.5 0 0 1-3 0zM16.5 8.5V10M15.5 10h2\"/><path d=\"M10.5 14.5h3v1.5a1.5 1.5 0 0 1-3 0zM12 17.5V19M11 19h2\"/>",
    "just-right": "<rect x=\"3.5\" y=\"3.5\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"13.5\" y=\"3.5\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"3.5\" y=\"13.5\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"13.5\" y=\"13.5\" width=\"7\" height=\"7\" rx=\"1.5\" stroke-dasharray=\"2 2\"/><path d=\"M8.5 17h6.5M13 15l2 2-2 2\"/>",
    "set-complete": "<rect x=\"4\" y=\"3.5\" width=\"16\" height=\"17\" rx=\"2\"/><path d=\"M7.5 8.5l1.5 1.5 3-3M7.5 15l1.5 1.5 3-3M14.5 9h2.5M14.5 15.5h2.5\"/>",
    "time-traveller": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"2\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/><path d=\"M16 15H9M11.5 12.5L9 15l2.5 2.5\"/>",
    "day-one": "<path d=\"M3 18h18M6 21h12\"/><path d=\"M7 18a5 5 0 0 1 10 0\"/><path d=\"M12 6.5v3M5.5 10l2 2M18.5 10l-2 2M2.5 14.5h2M19.5 14.5h2\"/>",
    "necromancer": "<path d=\"M7 20V9a5 5 0 0 1 10 0v11\"/><path d=\"M4 20h16\"/><path d=\"M12 9v5M10 11h4\"/><path d=\"M19 2.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z\"/>",
    "pile-of-shame": "<rect x=\"4\" y=\"15\" width=\"16\" height=\"5\" rx=\"1\"/><rect x=\"6\" y=\"9.8\" width=\"12\" height=\"5\" rx=\"1\" transform=\"rotate(-4 12 12.3)\"/><rect x=\"7.5\" y=\"4.6\" width=\"9\" height=\"5\" rx=\"1\" transform=\"rotate(5 12 7.1)\"/><path d=\"M2.5 13h.01M21.5 11h.01M20 6.5h.01\"/>",
    "glass-half-full": "<path d=\"M6 4h12l-1.5 15.5A1.5 1.5 0 0 1 15 21H9a1.5 1.5 0 0 1-1.5-1.5z\"/><path d=\"M6.8 12h10.4l-.7 7.5A1.5 1.5 0 0 1 15 21H9a1.5 1.5 0 0 1-1.5-1.5z\" fill=\"currentColor\" fill-opacity=\".3\" stroke=\"none\"/><path d=\"M6.8 12h10.4\"/>",
    "matchmaker": "<circle cx=\"6.5\" cy=\"10\" r=\"2.5\"/><path d=\"M2.5 19a4 4 0 0 1 8 0\"/><circle cx=\"17.5\" cy=\"10\" r=\"2.5\"/><path d=\"M13.5 19a4 4 0 0 1 8 0\"/><path d=\"M12 7.5s-2.2-1.2-2.2-2.7a1.1 1.1 0 0 1 2.2-.5 1.1 1.1 0 0 1 2.2.5c0 1.5-2.2 2.7-2.2 2.7z\" fill=\"currentColor\" stroke=\"none\"/>",
    "tourist": "<rect x=\"3.5\" y=\"8\" width=\"17\" height=\"12\" rx=\"2\"/><path d=\"M9 8V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8M8 8v12M16 8v12\"/>",
    "underdog": "<path d=\"M6.5 6.5L4 13.5l3 1M17.5 6.5l2.5 7-3 1\"/><path d=\"M7 8c1-1.8 3-3 5-3s4 1.2 5 3v7a5 5 0 0 1-10 0z\"/><path d=\"M10 11h.01M14 11h.01\"/><path d=\"M11 15h2l-1 1.2z\"/>",
    "dethroned": "<g transform=\"rotate(-18 12 12)\"><path d=\"M5 16L4 8l4 3 4-5 4 5 4-3-1 8z\"/></g><path d=\"M4 21h16\"/><path d=\"M19.5 4.5l1.5-1.5M20.5 8H22\"/>",
    "friday-13": "<rect x=\"4\" y=\"4\" width=\"16\" height=\"17\" rx=\"2\"/><path d=\"M4 8.5h16M8 2.5v3M16 2.5v3\"/><text x=\"12\" y=\"18.3\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"8\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">13</text>",
    "hello-there": "<path d=\"M4 5h12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 16 14H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 4 5z\"/><path d=\"M6 9.5h.01M10 9.5h.01M14 9.5h.01\"/><path d=\"M20 15c1 1 1 3 0 4M21.5 12.5c2 2 2 6.5 0 8.5\"/>",
    "imposter": "<path d=\"M3.5 20.5h17l-1.8-4.5H5.3z\"/><path d=\"M7 16v-4h10v4\" fill=\"currentColor\" fill-opacity=\".3\"/><ellipse cx=\"12\" cy=\"12\" rx=\"5\" ry=\"1.9\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M12 3v2.5M6.2 5l1.4 1.8M17.8 5l-1.4 1.8\"/>",
    "im-back-baby": "<path d=\"M9 4h8v5a4 4 0 0 1-8 0z\"/><path d=\"M9 6H6.5c0 2.5 1.2 4 3 4.5M17 6h2.5c0 2.5-1.2 4-3 4.5M13 13v3M9.5 20h7M10.5 17h5\"/><path d=\"M2.5 13.5a5 5 0 0 0 4 5M2.5 13.5l-.8 2.2M2.5 13.5l2.2.6\"/>",
    "friday-hunter": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"2\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/><circle cx=\"12\" cy=\"15\" r=\"2.6\"/><path d=\"M12 11.5v1.2M12 17.3v1.2M8.5 15h1.2M14.3 15h1.2\"/>",
    "is-anyone-there": "<path d=\"M4 4h12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 16 13H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 4 4z\"/><path d=\"M8.3 7a1.8 1.8 0 1 1 2.5 1.6c-.5.2-.8.6-.8 1.1V10M10 11.5h.01\"/><circle cx=\"19\" cy=\"17\" r=\"1.8\"/><path d=\"M16 22a3 3 0 0 1 6 0\"/>",
    grass: "<path d=\"M3 20h18\"/><path d=\"M5 20c0-3 .6-5 2-7M8.5 20c0-4 1-7 3-9.5M12 20c0-3-.6-6-2.6-8.5M15 20c0-4 1.4-7 4-9M18.5 20c0-2.5-.5-4.5-2-6\"/><circle cx=\"18.5\" cy=\"5\" r=\"2\"/>",
    weekend: "<rect x=\"3\" y=\"5\" width=\"18\" height=\"15\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/><path d=\"M6.5 13.5h.01M9.5 13.5h.01M12.5 13.5h.01M6.5 16.5h.01M9.5 16.5h.01M12.5 16.5h.01\"/><path d=\"M15.5 13l3.5 4M19 13l-3.5 4\"/>",
    gamepadheart: "<path d=\"M7 9h10a4 4 0 0 1 3.9 4.9l-.9 4a2.5 2.5 0 0 1-4.3 1.1L14 17h-4l-1.7 2a2.5 2.5 0 0 1-4.3-1.1l-.9-4A4 4 0 0 1 7 9z\"/><path d=\"M8 12v3M6.5 13.5h3\"/><path d=\"M16 14.6s-1.8-1-1.8-2.2a.9.9 0 0 1 1.8-.4.9.9 0 0 1 1.8.4c0 1.2-1.8 2.2-1.8 2.2z\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M12 3v3M8.5 4l1 2M15.5 4l-1 2\"/>",
    bars: "<path d=\"M4 20h16\"/><rect x=\"5\" y=\"11\" width=\"4\" height=\"9\" rx=\"1\"/><rect x=\"10\" y=\"6\" width=\"4\" height=\"14\" rx=\"1\"/><rect x=\"15\" y=\"14\" width=\"4\" height=\"6\" rx=\"1\"/>",
    cake: "<path d=\"M4 20.5h16M5 20.5v-7a1.5 1.5 0 0 1 1.5-1.5h11a1.5 1.5 0 0 1 1.5 1.5v7\"/><path d=\"M5 15.5c2.3 1.5 4.7 1.5 7 0s4.7-1.5 7 0\"/><path d=\"M12 12V8.5M12 6.5c-.8-.8-.8-1.9 0-3 .8 1.1.8 2.2 0 3z\"/>",
    calendar: "<rect x=\"4\" y=\"5\" width=\"16\" height=\"15\" rx=\"2\"/><path d=\"M4 10h16M9 3v4M15 3v4\"/><path d=\"M8.5 14h.01M12 14h.01M15.5 14h.01M8.5 17h.01M12 17h.01\"/>",
    camera: "<path d=\"M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z\"/><circle cx=\"12\" cy=\"13\" r=\"3.2\"/>",
    cat: "<path d=\"M5 20v-8.5L4 4l4.5 3.5h7L20 4l-1 7.5V20\"/><path d=\"M5 20h14\"/><path d=\"M9.5 12.5h.01M14.5 12.5h.01\"/><path d=\"M11 15.5l1 .8 1-.8\"/>",
    crowd: "<circle cx=\"12\" cy=\"7.5\" r=\"2.5\"/><circle cx=\"5.5\" cy=\"10\" r=\"2\"/><circle cx=\"18.5\" cy=\"10\" r=\"2\"/><path d=\"M7.5 19a4.5 4.5 0 0 1 9 0M2 18a3.5 3.5 0 0 1 5-3.2M22 18a3.5 3.5 0 0 0-5-3.2\"/>",
    crown: "<path d=\"M4 17.5L3 7.5l5 4 4-6 4 6 5-4-1 10z\"/><path d=\"M5 20.5h14\"/>",
    cursor: "<path d=\"M6 4l12 6.5-5.2 1.5L10.5 17z\"/><path d=\"M13 13l4.5 4.5\"/>",
    firework: "<path d=\"M12 12V21\"/><path d=\"M12 3v3M12 12l-5-5M12 12l5-5M12 12H4.5M12 12h7.5M7 17l-2 2M17 17l2 2\"/>",
    flame: "<path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\"/><path d=\"M12 21c-1.6 0-2.7-1.1-2.7-2.6 0-1.6 1.4-2.5 2.7-4.4 1.3 1.9 2.7 2.8 2.7 4.4 0 1.5-1.1 2.6-2.7 2.6z\"/>",
    gamepad: "<path d=\"M7 8h10a4 4 0 0 1 3.9 4.9l-.9 4a2.5 2.5 0 0 1-4.3 1.1L14 16h-4l-1.7 2a2.5 2.5 0 0 1-4.3-1.1l-.9-4A4 4 0 0 1 7 8z\"/><path d=\"M8 11v3M6.5 12.5h3M15.5 11.5h.01M17.5 13h.01\"/>",
    heart: "<path d=\"M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z\"/>",
    snail: "<circle cx=\"10\" cy=\"12.6\" r=\"5.8\"/><path d=\"M10 13a1.2 1.2 0 0 1 1.2 1.2 2.4 2.4 0 0 1-2.4 2.4 3.6 3.6 0 0 1-3.6-3.6 4.8 4.8 0 0 1 4.8-4.8\"/><path d=\"M2 20.2h15.2a3.6 3.6 0 0 0 3.6-3.6v-4.4\"/><path d=\"M20.8 12.2l-1.4-3.2M20.8 12.2l1.5-3\"/>",
    "short-king": "<path d=\"M3 9v11M2 9h2M2 20h2\"/><path d=\"M7.5 19l-1.2-7 4.2 3 3.5-5.2 3.5 5.2 4.2-3-1.2 7z\"/>",
    simulation: "<path d=\"M3 4h18v12H3zM9 20h6M12 16v4\"/><path d=\"M7.5 7h9v6h-9z\"/><path d=\"M10.8 9h2.4v2h-2.4z\"/>",
    bundles: "<path d=\"M3.5 13h8v7.5h-8zM12.5 13h8v7.5h-8zM8 5h8v8H8z\"/><path d=\"M12 5v8M7.5 13v7.5M16.5 13v7.5\"/>",
    moneybag: "<path d=\"M9 3.5h6l-1.6 3.2h-2.8z\"/><path d=\"M10.6 6.7C6.5 8.6 4 12.5 4 16a4.2 4.2 0 0 0 4.2 4.2h7.6A4.2 4.2 0 0 0 20 16c0-3.5-2.5-7.4-6.6-9.3\"/><path d=\"M14.6 11.6a3 3 0 1 0 0 4.8M9.2 13.2h4M9.2 14.8h4\"/>",
    stack64: "<path d=\"M10 2.8l6.6 3.7v7.4L10 17.6l-6.6-3.7V6.5z\"/><path d=\"M3.4 6.5L10 10.2l6.6-3.7M10 10.2v7.4\"/><text x=\"23\" y=\"22.8\" text-anchor=\"end\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"8.4\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">64</text>",
    blade66: "<path d=\"M8 2.5l1.7 2.2V16H6.3V4.7z\"/><path d=\"M3.8 16h8.4M8 16v3.6\"/><circle cx=\"8\" cy=\"20.9\" r=\"1.2\"/><text x=\"23\" y=\"15\" text-anchor=\"end\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"8.6\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">66</text>",
    "shooting-star": "<path d=\"M15 3l1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5z\"/><path d=\"M3 21l7.5-7.5M3 16.5l4.5-4.5M7.5 21l4.5-4.5\"/>",
    "no-signal": "<path d=\"M2 8.6a15 15 0 0 1 20 0M5.2 12.1a10.5 10.5 0 0 1 13.6 0M8.6 15.6a5.5 5.5 0 0 1 6.8 0\"/><circle cx=\"12\" cy=\"19.2\" r=\"1.1\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M3.5 3.5l17 17\"/>",
    "ng-plus": "<path d=\"M4 5v14l10.5-7z\"/><path d=\"M19.5 9v6M16.5 12h6\"/>",
    "pixel-heart": "<path d=\"M6 4h4v2h4V4h4v2h2v6h-2v2h-2v2h-2v2h-4v-2H8v-2H6v-2H4V6h2z\"/><path d=\"M7 8h2v2H7z\" fill=\"currentColor\" stroke=\"none\"/>",
    sunrise: "<path d=\"M2.5 20h19M7 20a5 5 0 0 1 10 0M12 13.2v-1.6M6.3 15.3l-1.1-1.1M17.7 15.3l1.1-1.1\"/><path d=\"M4.5 8.5c1.3-1 2.7-1 3.5 0 .8-1 2.2-1 3.5 0M13 5c1-.8 2.2-.8 2.8 0 .6-.8 1.8-.8 2.8 0\"/>",
    kite: "<path d=\"M15 2.5l5 5-5 7-5-7z\"/><path d=\"M10 7.5h10M15 2.5v12\"/><path d=\"M15 14.5c-1.5 1.8-.5 3.8-3.5 5.2S7 19.5 4 21.5\"/><path d=\"M11.5 19.7l-1-1.8M8 20.6l-.4-1.9\"/>",
    castaway: "<path d=\"M1.5 21.2c3.4-2.4 17.6-2.4 21 0\"/><path d=\"M17.5 19.6c0-4.2-.9-7.4-2.6-9.8\"/><path d=\"M14.9 9.8c-1.8-1.6-4.4-1.8-6.2-.4M14.9 9.8c.3-2.6 2.3-4.3 5-4.4M14.9 9.8c2.6-.7 5.2.2 6.6 2.4M14.9 9.8c-.9-1.9-.6-4 .6-5.6\"/><circle cx=\"6.5\" cy=\"15.6\" r=\"3.8\"/><path d=\"M2.9 14.6c2.6-.5 5.4.5 7 2.7M6.9 11.8c-1.7 1.4-2.4 4-1.3 7.4M10.2 14.4c-1.8-.1-3.6 1.4-4.6 4.6\"/>",
    butterfly: "<path d=\"M12 8v10M12 8l-1.6-2.8M12 8l1.6-2.8\"/><path d=\"M12 10.5C9.5 5 3.2 4.6 3.4 9.2s5.2 4.3 8.6 2.3M12 10.5c2.5-5.5 8.8-5.9 8.6-1.3s-5.2 4.3-8.6 2.3\"/><path d=\"M12 13c-3 .1-6.4 1.6-5.4 4.4s4.4 1 5.4-2.4M12 13c3 .1 6.4 1.6 5.4 4.4s-4.4 1-5.4-2.4\"/>",
    "instant-classic": "<circle cx=\"12\" cy=\"13.8\" r=\"7.6\"/><path d=\"M10 2.6h4M12 2.6v3.6M18.4 6.6l1.5-1.5\"/><path d=\"M12 9.6l1.3 2.6 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4z\" fill=\"currentColor\" stroke-width=\"1\"/>",
    "birthday-cake": "<path d=\"M3.5 21h17M5 21v-7.5h14V21\"/><path d=\"M5 16c1.2 1 2.3 1 3.5 0s2.3-1 3.5 0 2.3 1 3.5 0 2.3-1 3.5 0\"/><path d=\"M12 13.5V9.6\"/><path d=\"M12 7.6c-1-.9-1-2.1 0-3.6 1 1.5 1 2.7 0 3.6z\" fill=\"currentColor\" stroke-width=\"1\"/>",
    "two-tabs": "<path d=\"M3 4.5h12v10H3zM3 7.5h12\"/><path d=\"M9 9.5h12v10H9zM9 12.5h12\"/><circle cx=\"15\" cy=\"16.2\" r=\"1.6\"/>",
    echo: "<circle cx=\"12.6\" cy=\"9.6\" r=\"5\"/><path d=\"M16.2 13.2l5.3 5.3\"/><path d=\"M5.4 6.4a6 6 0 0 0 0 6.4M2.7 4.2a9.4 9.4 0 0 0 0 10.8\"/>",
    pong: "<path d=\"M12 3v18\" stroke-dasharray=\"1.6 2.2\" stroke-width=\"1.2\"/><path d=\"M3.5 6.5v6M20.5 11.5v6\" stroke-width=\"2.6\"/><circle cx=\"8\" cy=\"10\" r=\"1.7\" fill=\"currentColor\" stroke=\"none\"/>",
    gravity: "<path d=\"M2 21.5h20\"/><rect x=\"4\" y=\"3\" width=\"5\" height=\"5\" rx=\"1\" transform=\"rotate(-14 6.5 5.5)\"/><rect x=\"14.5\" y=\"8\" width=\"5\" height=\"5\" rx=\"1\" transform=\"rotate(16 17 10.5)\"/><circle cx=\"8.4\" cy=\"18.6\" r=\"2.5\"/><path d=\"M11.6 17.6c1-2.2 2.6-2.2 3.6 0\" stroke-dasharray=\"1 1.4\"/><path d=\"M6.5 10v2M17 15v2\"/>",
    "great-minds": "<circle cx=\"5.5\" cy=\"12\" r=\"2.6\"/><circle cx=\"18.5\" cy=\"12\" r=\"2.6\"/><path d=\"M1.5 21a4 4 0 0 1 8 0M14.5 21a4 4 0 0 1 8 0\"/><path d=\"M12 2.6a3.2 3.2 0 0 0-1.9 5.8v1.4h3.8V8.4A3.2 3.2 0 0 0 12 2.6zM10.6 11.6h2.8\"/><path d=\"M7.6 9.6l1.6-1.2M16.4 9.6l-1.6-1.2\"/>",
    "generation-gap": "<circle cx=\"6\" cy=\"4.6\" r=\"2\"/><path d=\"M6 6.6v7.4M6 8.8L3.4 12M6 8.8l2.6 2.4M6 14l-2 6.8M6 14l2 6.8M9.4 11.6v9.2\"/><circle cx=\"18\" cy=\"11.4\" r=\"1.7\"/><path d=\"M18 13.1v4.2M18 14.4l-2 1.6M18 14.4l2 1.6M18 17.3l-1.4 3.5M18 17.3l1.4 3.5\"/><path d=\"M11.6 16h2.8M12.6 15l-1 1 1 1M13.4 15l1 1-1 1\"/>",
    snowball: "<path d=\"M1.5 21.5h21\"/><circle cx=\"4\" cy=\"19.6\" r=\"1.6\"/><circle cx=\"9.6\" cy=\"18.2\" r=\"3\"/><circle cx=\"17.4\" cy=\"16.3\" r=\"4.9\"/><path d=\"M15.6 14.6h.01M18.8 15.4h.01M16.8 18.4h.01\" stroke-width=\"2\"/>",
    diet: "<circle cx=\"12\" cy=\"13\" r=\"6.4\"/><circle cx=\"12\" cy=\"13\" r=\"4\"/><path d=\"M12 11.4l.5 1 1.1.2-.8.8.2 1.1-1-.5-1 .5.2-1.1-.8-.8 1.1-.2z\" fill=\"currentColor\" stroke-width=\".8\"/><path d=\"M2.5 4v4.2a1.5 1.5 0 0 0 3 0V4M4 9.7V21M4 4v3\"/><path d=\"M21.5 21V4c-1.6 1-2.2 3.2-2.2 6.2h2.2\"/>",
    coffee: "<path d=\"M4 10h12v5.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 4 15.5z\"/><path d=\"M16 11.5h1.4a2.6 2.6 0 0 1 0 5.2H16M3 22h14\"/><path d=\"M8 3.2c-1 1.2 1 2.2 0 3.6M12 3.2c-1 1.2 1 2.2 0 3.6\"/>",
    goggles: "<circle cx=\"7.4\" cy=\"12.5\" r=\"4.2\"/><circle cx=\"16.6\" cy=\"12.5\" r=\"4.2\"/><path d=\"M11.6 12h.8M3.2 12H1.5M20.8 12h1.7\"/><circle cx=\"7.4\" cy=\"12.5\" r=\"1.4\"/><circle cx=\"16.6\" cy=\"12.5\" r=\"1.4\"/><path d=\"M5.6 6.4l1.2 1.6M18.4 6.4l-1.2 1.6M12 5v2\"/>",
    "quick-draw": "<path d=\"M10 3.5l9.5 9.2-4.2.9 2.5 5-2.1 1-2.5-5-3.2 2.9z\"/><path d=\"M1.5 7.5h5M2.5 11.5h4.5M1.5 15.5h5\"/>",
    kindred: "<circle cx=\"9\" cy=\"12\" r=\"6.2\"/><circle cx=\"15\" cy=\"12\" r=\"6.2\"/><path d=\"M12 9.6l.8 1.6 1.8.3-1.3 1.2.3 1.8-1.6-.8-1.6.8.3-1.8-1.3-1.2 1.8-.3z\" fill=\"currentColor\" stroke-width=\".9\"/>",
    biomes: "<circle cx=\"6\" cy=\"5.5\" r=\"2.2\"/><path d=\"M2 20.5h20\"/><path d=\"M2.5 20.5l6.5-10 4.6 7\"/><path d=\"M17.5 20.5v-2.6M17.5 7.5l-3.4 5h2l-2.6 4.4h8l-2.6-4.4h2z\"/>",
    "far-lands": "<circle cx=\"12\" cy=\"14.5\" r=\"6.5\"/><path d=\"M5.5 14.5h13M12 8c-1.9 1.8-2.8 4-2.8 6.5S10.1 19.2 12 21M12 8c1.9 1.8 2.8 4 2.8 6.5S13.9 19.2 12 21\"/><path d=\"M3.5 9C6 3 18 3 20.5 9\" stroke-dasharray=\"1.6 1.9\"/><circle cx=\"3.5\" cy=\"9.2\" r=\"1.3\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"20.5\" cy=\"9.2\" r=\"1.3\" fill=\"currentColor\" stroke=\"none\"/>",
    hourglass: "<path d=\"M6.5 3.5h11M6.5 20.5h11\"/><path d=\"M8 3.5c0 4.5 8 5 8 8.5s-8 4-8 8.5M16 3.5c0 4.5-8 5-8 8.5s8 4 8 8.5\"/>",
    hundred: "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M6.5 9.5l1.5-1v7\"/><ellipse cx=\"12\" cy=\"12\" rx=\"1.7\" ry=\"3.5\"/><ellipse cx=\"17\" cy=\"12\" rx=\"1.7\" ry=\"3.5\"/>",
    letter: "<rect x=\"3.5\" y=\"6\" width=\"17\" height=\"13\" rx=\"2\"/><path d=\"M4 7l8 6 8-6\"/><path d=\"M12 17.5s-2.5-1.4-2.5-3a1.3 1.3 0 0 1 2.5-.6 1.3 1.3 0 0 1 2.5.6c0 1.6-2.5 3-2.5 3z\" fill=\"currentColor\" stroke=\"none\"/>",
    map: "<path d=\"M3.5 6.5l5-2 7 2.5 5-2v13l-5 2-7-2.5-5 2z\"/><path d=\"M8.5 4.5v13M15.5 7v13\"/>",
    medal: "<path d=\"M8 3l2.5 6M16 3l-2.5 6\"/><circle cx=\"12\" cy=\"14.5\" r=\"5.5\"/><path d=\"M12 12v5M10.8 12.7L12 12\"/>",
    moon: "<path d=\"M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z\"/><path d=\"M17 4v2M16 5h2\"/>",
    needle: "<path d=\"M19.5 4.5L6 18l-1.5 1.5\"/><path d=\"M16 5.5l2.5 2.5\"/><ellipse cx=\"18\" cy=\"6\" rx=\"1\" ry=\"2\" transform=\"rotate(45 18 6)\"/><path d=\"M4 20c4-1 6 1.5 10-1\"/>",
    pen: "<path d=\"M15.5 4.5l4 4L9 19l-5 1 1-5z\"/><path d=\"M13.5 6.5l4 4\"/>",
    pennant: "<path d=\"M6 21V4\"/><path d=\"M6 4.5l12 4-12 4.5\"/>",
    people: "<circle cx=\"9\" cy=\"8.5\" r=\"3\"/><path d=\"M3.5 19a5.5 5.5 0 0 1 11 0\"/><circle cx=\"16.5\" cy=\"9.5\" r=\"2.5\"/><path d=\"M15.5 14.2A4.5 4.5 0 0 1 20.5 19\"/>",
    pin: "<path d=\"M9 3.5h6l-1 5 3.5 3.5h-11L10 8.5z\"/><path d=\"M12 12v8.5\"/>",
    question: "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 16.8h.01\"/>",
    redacted: "<path d=\"M14 3.5H6.5A1.5 1.5 0 0 0 5 5v14a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5z\"/><rect x=\"8\" y=\"10\" width=\"8\" height=\"2.2\" rx=\".5\" fill=\"currentColor\"/><rect x=\"8\" y=\"14.5\" width=\"5\" height=\"2.2\" rx=\".5\" fill=\"currentColor\"/>",
    scroll: "<path d=\"M7 4h10.5A2.5 2.5 0 0 1 20 6.5V7h-3v11.5a2.5 2.5 0 0 1-5 0V17H4v1.5A2.5 2.5 0 0 0 6.5 21H15\"/><path d=\"M7 4a2.5 2.5 0 0 0-2.5 2.5V17M9.5 9h4M9.5 12.5h4\"/>",
    search: "<circle cx=\"10.5\" cy=\"10.5\" r=\"6\"/><path d=\"M15 15l5.5 5.5\"/>",
    seedling: "<path d=\"M12 21v-8\"/><path d=\"M12 13c0-4-2.5-6.5-7-6.5 0 4 2.5 6.5 7 6.5zM12 11c0-3.5 2-6 6.5-6 0 3.5-2 6-6.5 6z\"/>",
    sparkle: "<path d=\"M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7z\"/><path d=\"M19 16v4M17 18h4\"/>",
    "long-haul": "<path d=\"M2.5 20.5L9 9l4 6.5 2.5-3.5 6 8.5z\"/><path d=\"M9 9V3.5l3.5 1.3L9 6.1\"/>",
    "so-close": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"4.8\"/><circle cx=\"12\" cy=\"12\" r=\"1.2\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M14.6 9.2L21 3M18.5 3H21v2.5\"/><path d=\"M14.6 9.2l-.9 2.6\"/>",
    globe: "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17M12 3.5c2.4 2.4 3.4 5.4 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.4-3.4-8.5s1-6.1 3.4-8.5z\"/>",
    apple: "<path d=\"M12 7.5c-1.5-1-5-1.2-6.5 1.5S5 16 7 18.5s3.5 2.5 5 1.5c1.5 1 3 1 5-1.5S20 11.7 18.5 9 13.5 6.5 12 7.5z\"/><path d=\"M12 7.5c0-2 .8-3.5 2.5-4.5\"/><path d=\"M12 6c-1.5-.2-3-1.2-3.3-2.8 1.6 0 3 .9 3.3 2.8z\"/>",
    "night-shift": "<path d=\"M14 3.5a8.5 8.5 0 1 0 6.5 12.5A7 7 0 0 1 14 3.5z\"/><path d=\"M10 9.5v3.5l2.5 1.5\"/>",
    toolbox: "<rect x=\"3\" y=\"9\" width=\"18\" height=\"11\" rx=\"1.5\"/><path d=\"M9 9V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V9M3 13.5h18M10.5 13.5v2h3v-2\"/>",
    commitment: "<path d=\"M12 20s-7.5-4.4-7.5-10A4 4 0 0 1 12 7.5 4 4 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z\"/><path d=\"M12 7.5l-1.5 4 3 2-1.5 4\"/>",
    tutorial: "<path d=\"M2.5 9L12 4.5 21.5 9 12 13.5z\"/><path d=\"M6.5 11v4.5c1.5 1.5 3.5 2.2 5.5 2.2s4-.7 5.5-2.2V11M21.5 9v5\"/>",
    "alpha-omega": "<text x=\"6.5\" y=\"17\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"12\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">A</text><text x=\"17.5\" y=\"17\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"12\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">Z</text><path d=\"M10.5 13h3M12.5 11.5l1.5 1.5-1.5 1.5\"/>",
    sequel: "<rect x=\"3\" y=\"6\" width=\"10\" height=\"13\" rx=\"1.5\"/><rect x=\"11\" y=\"4\" width=\"10\" height=\"13\" rx=\"1.5\" fill=\"currentColor\" fill-opacity=\".15\"/><text x=\"16\" y=\"13.6\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"7\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">2</text>",
    remaster: "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"12\" rx=\"1.5\"/><path d=\"M9 21h6M12 17v4\"/><path d=\"M12 7.5c.4 1.7 1.3 2.6 3 3-1.7.4-2.6 1.3-3 3-.4-1.7-1.3-2.6-3-3 1.7-.4 2.6-1.3 3-3z\"/>",
    "two-weeks": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"2\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/><path d=\"M7 13.5h10M7 16.5h10\"/>",
    speed: "<path d=\"M3.5 17a8.5 8.5 0 1 1 17 0\"/><path d=\"M12 17l4.5-6\"/><circle cx=\"12\" cy=\"17\" r=\"1.3\"/><path d=\"M6 17h.01M18 17h.01M7.8 10.8l.01.01M12 8.5v.01\"/>",
    dice: "<rect x=\"3.5\" y=\"3.5\" width=\"12\" height=\"12\" rx=\"2.5\"/><path d=\"M7 7h.01M12 12h.01M9.5 9.5h.01\"/><path d=\"M15.5 8.5h2.5a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 8.5 18v-2.5\"/><path d=\"M14 18h.01M17 15h.01\"/>",
    nemesis: "<circle cx=\"5.5\" cy=\"9\" r=\"2.6\"/><circle cx=\"18.5\" cy=\"9\" r=\"2.6\"/><path d=\"M1.5 19.5a4 4 0 0 1 8 0M14.5 19.5a4 4 0 0 1 8 0\"/><path d=\"M3.6 6.2l2.6 1.2M20.4 6.2l-2.6 1.2\"/><path d=\"M12.9 5.5l-2.3 4.8h2.8l-2.3 4.9\" stroke-width=\"1.9\"/>",
    "summer-sale": "<circle cx=\"12\" cy=\"8\" r=\"3.2\"/><path d=\"M12 2v1.2M17.5 4.5l-.9.9M6.5 4.5l.9.9M19.5 8h-1.2M5.7 8H4.5\"/><path d=\"M4.5 13h15l-1.5 7.5h-12z\"/><path d=\"M9.5 16.5l5 0M14 15l-4 4\"/>",
    squad: "<circle cx=\"8\" cy=\"7.5\" r=\"2.3\"/><circle cx=\"16\" cy=\"7.5\" r=\"2.3\"/><path d=\"M4 15a4 4 0 0 1 8 0M12 15a4 4 0 0 1 8 0\"/><circle cx=\"12\" cy=\"14.5\" r=\"2.3\" fill=\"currentColor\" fill-opacity=\".3\"/><path d=\"M7.5 21.5a4.5 4.5 0 0 1 9 0\"/>",
    terminal: "<rect x=\"2.5\" y=\"4\" width=\"19\" height=\"16\" rx=\"2\"/><path d=\"M2.5 8h19\"/><path d=\"M6 12l2.5 2L6 16M11 16.5h4\"/><path d=\"M17.5 11.5l2 2M19.5 11.5l-2 2\" stroke-width=\"1.4\"/>",
    glasses: "<circle cx=\"6.5\" cy=\"14\" r=\"3.8\"/><circle cx=\"17.5\" cy=\"14\" r=\"3.8\"/><path d=\"M10.3 13.5c1-.8 2.4-.8 3.4 0M2.7 13l-.7-4.5M21.3 13l.7-4.5\"/><path d=\"M4.8 12.6l1.6-1.4M15.8 12.6l1.6-1.4\"/>",
    insomniac: "<path d=\"M2 16s3.6-5.5 10-5.5S22 16 22 16s-3.6 5.5-10 5.5S2 16 2 16z\"/><circle cx=\"12\" cy=\"16\" r=\"2.6\"/><circle cx=\"12\" cy=\"16\" r=\".8\" fill=\"currentColor\" stroke=\"none\"/><g fill=\"currentColor\" stroke=\"none\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\"><text x=\"4\" y=\"8.6\" font-size=\"5.2\">z</text><text x=\"8.6\" y=\"7.4\" font-size=\"6.6\">Z</text><text x=\"14.6\" y=\"5.6\" font-size=\"5.2\">z</text></g>",
    keyboard: "<rect x=\"2.5\" y=\"6\" width=\"19\" height=\"12\" rx=\"2\"/><path d=\"M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M6 14h2.5M11 14h7\"/>",
    "group-effort": "<circle cx=\"6.5\" cy=\"7\" r=\"1.6\"/><circle cx=\"12\" cy=\"7\" r=\"1.6\"/><circle cx=\"17.5\" cy=\"7\" r=\"1.6\"/><path d=\"M6.5 9v5M12 9v5M17.5 9v5\"/><path d=\"M6.5 11l-3.5 7M12 11l-3.5 7M17.5 11l-3.5 7\"/><path d=\"M2 14h20l-2.2 3.6H4.2z\"/><path d=\"M2 21c1.7-1 3.3-1 5 0s3.3 1 5 0 3.3-1 5 0 3.3 1 5 0\"/>",
    brain: "<path d=\"M12 5.5a3 3 0 0 0-5.3 1.3A3 3 0 0 0 4 10.5a3 3 0 0 0 .6 4.6A3 3 0 0 0 8 19a3 3 0 0 0 4-.3 3 3 0 0 0 4 .3 3 3 0 0 0 3.4-3.9 3 3 0 0 0 .6-4.6 3 3 0 0 0-2.7-3.7A3 3 0 0 0 12 5.5z\"/><path d=\"M12 5.5v13.2M8.3 10.5c1.4 0 2.4.9 2.4 2.3M15.7 10.5c-1.4 0-2.4.9-2.4 2.3M7.5 15.5h1.5M15 15.5h1.5\"/>",
    cards: "<rect x=\"3.5\" y=\"6\" width=\"10\" height=\"14\" rx=\"1.5\" transform=\"rotate(-12 8.5 13)\"/><rect x=\"10.5\" y=\"4\" width=\"10\" height=\"14\" rx=\"1.5\" transform=\"rotate(10 15.5 11)\"/><path d=\"M15.6 8.6l1.3 2.4-2.1 1.7-1.3-2.4z\" fill=\"currentColor\" stroke=\"none\"/>",
    faithful: "<path d=\"M12 5.5c-1.2-1.6-2.4-2.4-3.6-2.4a2.4 2.4 0 0 0 0 4.8c1.2 0 2.4-.8 3.6-2.4zm0 0c1.2 1.6 2.4 2.4 3.6 2.4a2.4 2.4 0 0 0 0-4.8c-1.2 0-2.4.8-3.6 2.4z\"/><path d=\"M6.5 10h11a4 4 0 0 1 3.9 4.8l-.8 3.8a2.3 2.3 0 0 1-4 1L15 18H9l-1.6 1.6a2.3 2.3 0 0 1-4-1l-.8-3.8A4 4 0 0 1 6.5 10z\"/><path d=\"M7.6 12.8v3M6.1 14.3h3M16 13.6h.01M18 15.4h.01\"/>",
    "second-chance": "<path d=\"M4 12a8 8 0 1 0 2.4-5.7\"/><path d=\"M4 4v4.5h4.5\"/><path d=\"M8.5 12.5l2.5 2.5 4.5-5\"/>",
    "full-house": "<path d=\"M3 11l9-7 9 7\"/><path d=\"M5 9.5V20h14V9.5\"/><path d=\"M9 20v-5h6v5\"/><path d=\"M12 7.6l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2z\" fill=\"currentColor\" stroke=\"none\"/>",
    stack: "<rect x=\"6\" y=\"8\" width=\"13\" height=\"12\" rx=\"2\"/><path d=\"M8.5 5h9.5a2 2 0 0 1 2 2v9.5M4 11v7\"/>",
    star: "<path d=\"M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z\"/>",
    tree: "<path d=\"M12 3l5 6h-2.5l4 5.5h-3l3.5 4.5H5l3.5-4.5h-3l4-5.5H7z\"/><path d=\"M12 19v2.5\"/>",
    trophy: "<path d=\"M8 4h8v6a4 4 0 0 1-8 0z\"/><path d=\"M8 6H5c0 3 1.5 4.5 3.5 5M16 6h3c0 3-1.5 4.5-3.5 5M12 14v3.5M8.5 20.5h7M9.5 17.5h5\"/>",
    versus: "<path d=\"M4 8h13l-3-3M20 16H7l3 3\"/>",
    // Their own (once shared with another cheevo), and the Companion app's.
    "stopwatch-plus": "<circle cx=\"11\" cy=\"12.5\" r=\"7.5\"/><path d=\"M11 8.5v4l2.5 1.5M9 3h4M11 3v2\"/><path d=\"M19.5 3v5M17 5.5h5\"/>",
    "mouse-right": "<rect x=\"3.5\" y=\"3\" width=\"11\" height=\"17\" rx=\"5.5\"/><path d=\"M9 3v6.5M3.5 9.5h11\"/><path d=\"M9 3a5.5 5.5 0 0 1 5.5 5.5v1H9z\" fill=\"currentColor\" fill-opacity=\".45\"/><rect x=\"15\" y=\"11\" width=\"6.5\" height=\"9\" rx=\"1\"/><path d=\"M16.8 13.5h3M16.8 15.5h3M16.8 17.5h2\"/>",
    "printer": "<path d=\"M7 9V3.5h10V9\"/><rect x=\"3.5\" y=\"9\" width=\"17\" height=\"8\" rx=\"1.5\"/><path d=\"M7 14.5h10v6H7z\"/><path d=\"M9.5 17h5M9.5 19h3\"/><circle cx=\"17.2\" cy=\"11.8\" r=\".6\" fill=\"currentColor\"/>",
    "clock-1337": "<rect x=\"2\" y=\"6\" width=\"20\" height=\"12\" rx=\"2\"/><text x=\"12\" y=\"14.9\" text-anchor=\"middle\" font-family=\"Consolas, monospace\" font-size=\"7\" font-weight=\"700\" fill=\"currentColor\" stroke=\"none\">13:37</text>",
    "person-plus": "<circle cx=\"9\" cy=\"8\" r=\"3.5\"/><path d=\"M2.5 20a6.5 6.5 0 0 1 13 0\"/><path d=\"M19 8v6M16 11h6\"/>",
    "ice-cube": "<path d=\"M12 2.5l8 4.5v10l-8 4.5L4 17V7z\"/><path d=\"M4 7l8 4.5L20 7M12 11.5v10\"/><path d=\"M7 10.5l1.6 2.5-1.2 1.6 1.7 2.6\" stroke-width=\"1.3\"/>",
    "ring-of-friends": "<circle cx=\"12\" cy=\"12\" r=\"2.8\" fill=\"currentColor\" fill-opacity=\".4\"/><circle cx=\"12\" cy=\"3.8\" r=\"1.8\"/><circle cx=\"19.1\" cy=\"7.9\" r=\"1.8\"/><circle cx=\"19.1\" cy=\"16.1\" r=\"1.8\"/><circle cx=\"12\" cy=\"20.2\" r=\"1.8\"/><circle cx=\"4.9\" cy=\"16.1\" r=\"1.8\"/><circle cx=\"4.9\" cy=\"7.9\" r=\"1.8\"/>",
    "two-houses": "<path d=\"M2 12l4.5-4 4.5 4v8.5H2z\"/><path d=\"M13 12l4.5-4 4.5 4v8.5h-9z\"/><path d=\"M5 20.5v-4h3v4M16 20.5v-4h3v4\"/><path d=\"M12 6.6s-1.6-1-1.6-2a.8.8 0 0 1 1.6-.4.8.8 0 0 1 1.6.4c0 1-1.6 2-1.6 2z\" fill=\"currentColor\" fill-opacity=\".45\"/>",
    "open-door": "<path d=\"M4 21V3.5h10V21\"/><path d=\"M4 3.5l6 2.5v17L4 21\" fill=\"currentColor\" fill-opacity=\".2\"/><circle cx=\"8.5\" cy=\"13\" r=\".7\" fill=\"currentColor\"/><path d=\"M2 21h20\"/><path d=\"M18.5 13.5s-2.6-1.6-2.6-3.3a1.3 1.3 0 0 1 2.6-.6 1.3 1.3 0 0 1 2.6.6c0 1.7-2.6 3.3-2.6 3.3z\" fill=\"currentColor\" fill-opacity=\".4\"/>",
    "link-plus": "<path d=\"M9.5 14.5l5-5\"/><path d=\"M11 6.5l1.5-1.5a3.5 3.5 0 0 1 5 5L16 11.5M13 17.5L11.5 19a3.5 3.5 0 0 1-5-5L8 12.5\"/><path d=\"M19.5 15.5v6M16.5 18.5h6\"/>",
    "megaphone": "<path d=\"M3 10v4h3l8 5V5L6 10z\"/><path d=\"M17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11\"/>",
    "high-five": "<path d=\"M8.5 21v-3.5L5.3 13a1.4 1.4 0 0 1 2.3-1.6l1.6 2V5.8a1.3 1.3 0 0 1 2.6 0V11V4.3a1.3 1.3 0 0 1 2.6 0V11V5.8a1.3 1.3 0 0 1 2.6 0v8.4c0 3.4-1.4 5.4-3.4 6.8z\"/><path d=\"M19.5 3.5l1.6-1.6M20.8 7.3h1.8M4 3.5L2.4 1.9\" stroke-width=\"1.4\"/>",
    "diary": "<path d=\"M5 4.5A1.5 1.5 0 0 1 6.5 3H17v15H6.5A1.5 1.5 0 0 0 5 19.5z\"/><path d=\"M5 19.5A1.5 1.5 0 0 0 6.5 21H17v-3\"/><path d=\"M17 8.5h2.5v4H17\"/><path d=\"M8.5 7.5h5M8.5 10.5h3.5\"/><path d=\"M12.6 15.4s-1.9-1.1-1.9-2.3a.95.95 0 0 1 1.9-.5.95.95 0 0 1 1.9.5c0 1.2-1.9 2.3-1.9 2.3z\" fill=\"currentColor\" fill-opacity=\".35\"/>",
    "bell-off": "<path d=\"M6 16.5V11a6 6 0 0 1 9.4-4.9M18 10.6v5.9l1.5 1.5H7\"/><path d=\"M10 20.5a2 2 0 0 0 4 0\"/><path d=\"M3.5 3.5l17 17\"/>",
    "gem": "<path d=\"M6.5 5h11l3.5 5-9 11L3 10z\"/><path d=\"M3 10h18M10 5l-1.5 5L12 21l3.5-11L14 5\"/><path d=\"M20 1.5v3M18.5 3h3M3.5 15.5v2.5M2.3 16.8h2.4\" stroke-width=\"1.3\"/>",
    "prism": "<path d=\"M11 4l7 13H4z\"/><path d=\"M1.5 12.5l6-1\"/><path d=\"M14.7 11.3l7.3-2.3M15 12.6l7 .6M15.3 13.9l6.7 3.1\"/>",
    "cursor-fire": "<path d=\"M8 11l11 6-4.6 1.4-2 4.6z\" fill=\"currentColor\" fill-opacity=\".3\"/><path d=\"M7.5 8.5C6 7 6.3 4.8 8 3c.2 1.2.9 1.8 1.6 1.2 1.3 1.4 1.2 3.2-.3 4.6M12.8 9.8c-1.2-1.4-.9-3 .4-4.3.2.9.7 1.3 1.2.9 1 1 .9 2.4-.2 3.5M4.2 13.2c-1.4-1-1.6-2.6-.7-4 .4.8 1 1 1.4.6.8 1 .8 2.3-.1 3.3\"/>",
    "thx-bubbles": "<path d=\"M2.5 5.5A1.5 1.5 0 0 1 4 4h10a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 14 13H8l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5z\"/><text x=\"9\" y=\"10.9\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"5.6\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">thx</text><path d=\"M17.5 9.5h2.5a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5h-.5v2.5l-3-2.5h-4.5A1.5 1.5 0 0 1 10.5 16v-1\" fill=\"currentColor\" fill-opacity=\".25\"/><text x=\"16.3\" y=\"16\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"4.8\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">u2</text>",
    "owl": "<path d=\"M5.5 8.5C5.5 5.5 8 3.5 12 3.5s6.5 2 6.5 5V15c0 3.6-2.9 6.5-6.5 6.5S5.5 18.6 5.5 15z\"/><path d=\"M5.5 3.5l2.5 2.3M18.5 3.5L16 5.8\"/><circle cx=\"9.2\" cy=\"10.5\" r=\"2.3\"/><circle cx=\"14.8\" cy=\"10.5\" r=\"2.3\"/><circle cx=\"9.2\" cy=\"10.5\" r=\".7\" fill=\"currentColor\"/><circle cx=\"14.8\" cy=\"10.5\" r=\".7\" fill=\"currentColor\"/><path d=\"M11.2 13.3l.8 1.2.8-1.2z\" fill=\"currentColor\"/><path d=\"M9 17.5l1 .8 1-.8 1 .8 1-.8 1 .8\" stroke-width=\"1.3\"/>",
    "cake-one": "<path d=\"M5 20.5v-6a1.5 1.5 0 0 1 1.5-1.5h11a1.5 1.5 0 0 1 1.5 1.5v6M3.5 20.5h17\"/><path d=\"M5 16.8c1.2 1 2.3 1 3.5 0s2.3-1 3.5 0 2.3 1 3.5 0 2.3-1 3.5 0\"/><path d=\"M10.6 9l1.6-1.4V13\" stroke-width=\"1.9\"/><path d=\"M12.2 2.6c.9 1 1.2 1.8.8 2.5a.8.8 0 0 1-1.5 0c-.4-.7-.1-1.5.7-2.5z\" fill=\"currentColor\" fill-opacity=\".5\"/>",
    "second": "<rect x=\"2.5\" y=\"4\" width=\"13\" height=\"10\" rx=\"1.5\"/><path d=\"M6 17.5h6M9 14v3.5\"/><rect x=\"13\" y=\"9.5\" width=\"8.5\" height=\"11\" rx=\"1.5\" fill=\"currentColor\" fill-opacity=\".25\"/><path d=\"M16 17.8h2.5\"/>",
    "sync-swim": "<path d=\"M6.8 9.2A5.3 5.3 0 0 1 16.6 6.3M16.9 3v3.6h-3.6\"/><path d=\"M17.2 9.6a5.3 5.3 0 0 1-9.8 2.9M7.1 16v-3.6h3.6\"/><path d=\"M2.5 20c1.6-1.3 3.2-1.3 4.8 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0 3.2 1.3 4.8 0\"/>",
    "target-star": "<circle cx=\"12\" cy=\"12\" r=\"7.5\"/><path d=\"M12 2v3M12 19v3M2 12h3M19 12h3\"/><path d=\"M12 8.4l1.1 2.2 2.4.4-1.7 1.7.4 2.4-2.2-1.2-2.2 1.2.4-2.4-1.7-1.7 2.4-.4z\" fill=\"currentColor\" fill-opacity=\".3\"/>",
    "called-it": "<path d=\"M8.5 2.5h7l-1.2 5 3.2 3.2h-11l3.2-3.2z\"/><path d=\"M12 10.7v6.8\"/><circle cx=\"17.8\" cy=\"17.8\" r=\"3.9\" fill=\"currentColor\" fill-opacity=\".25\"/><path d=\"M16.1 17.9l1.2 1.2 2.3-2.4\"/>",
    "moon-zz": "<path d=\"M14.5 3.5a8.5 8.5 0 1 0 6 13.8A7.5 7.5 0 0 1 14.5 3.5z\"/><path d=\"M17.5 3h3.5l-3.5 3.8H21\" stroke-width=\"1.5\"/><path d=\"M8 11.5h.01M11 15h.01\" />",
    "mirror-heart": "<ellipse cx=\"12\" cy=\"10\" rx=\"6\" ry=\"7.5\"/><path d=\"M12 17.5V21M9 21h6\"/><path d=\"M12 12.6s-2.5-1.5-2.5-3.1a1.25 1.25 0 0 1 2.5-.6 1.25 1.25 0 0 1 2.5.6c0 1.6-2.5 3.1-2.5 3.1z\" fill=\"currentColor\" fill-opacity=\".3\"/>",
    "pair": "<circle cx=\"6.5\" cy=\"7.5\" r=\"2.5\"/><circle cx=\"17.5\" cy=\"7.5\" r=\"2.5\"/><path d=\"M2.5 19v-2.5a4 4 0 0 1 6.5-3.1M21.5 19v-2.5a4 4 0 0 0-6.5-3.1\"/><path d=\"M9 13.4l3 2.6 3-2.6\"/>",
    "cursor-69": "<path d=\"M3.5 3l9 5-4 1.3-1.7 4z\"/><text x=\"16.2\" y=\"20.6\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"9.5\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">69</text>",
    "trophy-star": "<path d=\"M7 3.5h10v5a5 5 0 0 1-10 0z\"/><path d=\"M7 5H4.5v1.3a3.2 3.2 0 0 0 3 3.2M17 5h2.5v1.3a3.2 3.2 0 0 1-3 3.2\"/><path d=\"M12 13.5V17M9.5 17h5v3.5h-5zM7.5 20.5h9\"/><path d=\"M12 5.6l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2z\" fill=\"currentColor\" fill-opacity=\".35\" stroke-width=\"1.2\"/>",
    "crowd-you": "<circle cx=\"12\" cy=\"7.5\" r=\"2.6\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M7.8 17a4.2 4.2 0 0 1 8.4 0z\" fill=\"currentColor\" fill-opacity=\".35\"/><circle cx=\"5\" cy=\"10\" r=\"2\"/><path d=\"M1.8 17.5a3.2 3.2 0 0 1 5-2.6\"/><circle cx=\"19\" cy=\"10\" r=\"2\"/><path d=\"M22.2 17.5a3.2 3.2 0 0 0-5-2.6\"/><path d=\"M3 20.5h18\"/>",
    "tag-clock": "<path d=\"M2.8 10.5V4.3a1.5 1.5 0 0 1 1.5-1.5h6.2l6.8 6.8\"/><path d=\"M10.5 18.2L2.8 10.5\"/><circle cx=\"7\" cy=\"7\" r=\"1.3\"/><circle cx=\"16.8\" cy=\"16.8\" r=\"4.7\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M16.8 14.4v2.4l1.6 1.1\"/>",
    "spotlight": "<path d=\"M9.5 2.5h5l5.5 16H4z\" fill=\"currentColor\" fill-opacity=\".14\"/><path d=\"M12 9l1.2 2.3 2.5.4-1.8 1.8.4 2.5-2.3-1.2-2.3 1.2.4-2.5-1.8-1.8 2.5-.4z\" fill=\"currentColor\" fill-opacity=\".45\"/><path d=\"M2.5 21.5h19\"/>",
    "flame-hot": "<path d=\"M12 21.5c-4 0-6.5-2.6-6.5-6.2 0-4.3 4-6 4.5-10.8 3 2 5 4.6 4.6 7.8 1-.6 1.6-1.7 1.8-3 1.7 1.6 2.1 3.7 2.1 5.9 0 3.7-2.5 6.3-6.5 6.3z\"/><path d=\"M12 21.5c-1.8 0-3-1.2-3-3 0-2 1.6-2.7 2.3-4.6 1.7 1.2 3.7 2.4 3.7 4.6 0 1.8-1.2 3-3 3z\" fill=\"currentColor\" fill-opacity=\".4\"/>",
    "library-card": "<rect x=\"2.5\" y=\"5\" width=\"19\" height=\"14\" rx=\"2\"/><rect x=\"5.5\" y=\"8.5\" width=\"5\" height=\"6.5\" rx=\"1\"/><path d=\"M13 9.5h5.5M13 12h5.5M13 14.5h3.5\"/>",
    "stopwatch-flag": "<circle cx=\"10\" cy=\"13.5\" r=\"7\"/><path d=\"M10 13.5V10M8 3.5h4M10 3.5v3\"/><path d=\"M17.5 2.5v7.5M17.5 2.5h4l-1 1.7 1 1.7h-4\" fill=\"currentColor\" fill-opacity=\".3\"/>",
    "calendar-seasons": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"2\"/><path d=\"M3.5 9.5h17M8 3v4M16 3v4\"/><circle cx=\"8.5\" cy=\"15\" r=\"1.8\"/><path d=\"M8.5 11.8v.8M8.5 17.4v.8M5.3 15h.8M10.9 15h.8\"/><path d=\"M15.5 12.4v5.2M13.3 13.7l4.4 2.6M13.3 16.3l4.4-2.6\"/>",
    "calendar-heart": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"2\"/><path d=\"M3.5 9.5h17M8 3v4M16 3v4\"/><path d=\"M12 18.2s-3.2-1.9-3.2-4a1.6 1.6 0 0 1 3.2-.8 1.6 1.6 0 0 1 3.2.8c0 2.1-3.2 4-3.2 4z\" fill=\"currentColor\" fill-opacity=\".3\"/>",
  };

  /** Which line icon each everyday achievement uses. */
  // Franchise Fan: three boxes of one series, numbered. Moving Target: a target, and an arrow climbing past it.
  LINE["franchise-fan"] = "<rect x=\"2.5\" y=\"7\" width=\"6\" height=\"12\" rx=\"1\"/><rect x=\"9\" y=\"5\" width=\"6\" height=\"14\" rx=\"1\"/>"
    + "<rect x=\"15.5\" y=\"3\" width=\"6\" height=\"16\" rx=\"1\"/><path d=\"M2.5 21.5h19M5.5 10v2.5M11 8v2.5M13 8v2.5M17.5 6v2.5M19.5 6v2.5M18.5 6v2.5\"/>";
  LINE["moving-target"] = "<circle cx=\"10\" cy=\"14\" r=\"7\"/><circle cx=\"10\" cy=\"14\" r=\"3.5\"/><circle cx=\"10\" cy=\"14\" r=\".6\"/>"
    + "<path d=\"M13 11l8-8M16 3h5v5\"/>";
  // Cheevio profiles: two who follow each other, a letter with a crosshair, two letters, a thumbs up, a first reply, a GG and one back, a phone.
  LINE["companionship"] = "<circle cx=\"7\" cy=\"7.5\" r=\"2.8\"/><circle cx=\"17\" cy=\"7.5\" r=\"2.8\"/><path d=\"M2.5 16a4.5 4.5 0 0 1 9 0M12.5 16a4.5 4.5 0 0 1 9 0\"/><path d=\"M7 20.5h10M9 18.8l-2 1.7 2 1.7M15 18.8l2 1.7-2 1.7\"/>";
  LINE["dear-hunter"] = "<path d=\"M11.5 20.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5h11A1.5 1.5 0 0 1 18.5 5v5.5\"/><path d=\"M8 7.5h4M8 11h6.5M8 14.5h3\"/><circle cx=\"17\" cy=\"17.5\" r=\"3\"/><path d=\"M17 13v2.5M17 19.5V22M12.5 17.5H15M19 17.5h2.5\"/>";
  LINE["pen-pals"] = "<rect x=\"2.5\" y=\"3.5\" width=\"12\" height=\"8.5\" rx=\"1.5\"/><path d=\"M3 4.5l5.5 4 5.5-4\"/><rect x=\"9.5\" y=\"13\" width=\"12\" height=\"8.5\" rx=\"1.5\"/><path d=\"M10 14l5.5 4 5.5-4\"/><path d=\"M18 5.5a3 3 0 0 1 2 3v1.5M6 18.5a3 3 0 0 1-2-3V14\"/>";
  LINE["good-sport"] = "<path d=\"M7.5 11v9H4v-9z\"/><path d=\"M7.5 11.5l3.8-7.8a2 2 0 0 1 2 2.2l-.5 3.6h5.4a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.8a1.9 1.9 0 0 1-1.9 1.6H7.5\"/>";
  LINE["first-gg"] = "<path d=\"M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 20 17h-8l-4 4v-4H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5z\"/><path d=\"M9 8.5l1.8-1v6.5M15.5 7.5v3.8M15.5 14h.01\"/>";
  LINE["thx-u2"] = "<path d=\"M4 9h14l-3.5-3.5M20 15H6l3.5 3.5\"/><path d=\"M4 9v2.5M20 15v-2.5\"/>";
  // A smiling message and its three readers, a ghost fading out, an eye wide open.
  LINE["conversation-starter"] = "<path d=\"M5 3h14a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 19 13h-6.5L9 16v-3H5a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 5 3z\"/><path d=\"M9.5 6.3h.01M14.5 6.3h.01M9 9c1.6 1.5 4.4 1.5 6 0\"/><circle cx=\"5.5\" cy=\"20\" r=\"1.7\"/><circle cx=\"12\" cy=\"20\" r=\"1.7\"/><circle cx=\"18.5\" cy=\"20\" r=\"1.7\"/>";
  LINE["ghost-mode"] = "<path d=\"M6 20V11a6 6 0 0 1 12 0v9l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5z\" stroke-dasharray=\"2.4 2.6\"/><path d=\"M9 11.5h2M13 11.5h2\"/><path d=\"M3.5 3.5l17 17\"/>";
  LINE["caught-you"] = "<path d=\"M2.5 13S6 6.5 12 6.5 21.5 13 21.5 13 18 19.5 12 19.5 2.5 13 2.5 13z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/><path d=\"M12 1.8v2M5.2 3.8l1.2 1.7M18.8 3.8l-1.2 1.7\"/>";
  LINE["doomscroller"] = "<rect x=\"6\" y=\"2.5\" width=\"12\" height=\"19\" rx=\"2.5\"/><path d=\"M9 6.5h6M9 9.5h6\"/><path d=\"M12 12.5v5.5M9.5 15.5l2.5 2.5 2.5-2.5\"/>";
  // An arm round a friend, the second controller, two rings sharing a star, a face of two minds, a heart with a 12, a read message,
  // a smiling clapperboard, four faces, and a window closing.
  LINE["i-got-you"] = "<circle cx=\"8\" cy=\"6.500\" r=\"3\"/><circle cx=\"16.500\" cy=\"7.500\" r=\"2.600\"/><path d=\"M2.500 20.500v-3a5 5 0 0 1 5-5h1c2 0 3.200 1 5 1h4a1.600 1.600 0 0 1 0 3.200h-4c-1 0-1.800-.2-2.500-.5v4.300\"/><path d=\"M20.500 20.500v-4.500c0-1.600-.8-2.800-2-3.400\"/>";
  LINE["player-2"] = "<path d=\"M7 8h10a4.500 4.500 0 0 1 4.400 3.600l.9 4.600a2.500 2.500 0 0 1-4.400 2L15.800 16H8.200l-2.100 2.200a2.500 2.500 0 0 1-4.400-2l.9-4.600A4.500 4.500 0 0 1 7 8z\"/><path d=\"M7.300 10.300v3M5.800 11.800h3M12 8V5.500M9.500 5.500h5\"/><text x=\"16.300\" y=\"14.300\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"6.500\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">2</text>";
  LINE["better-together"] = "<circle cx=\"8.500\" cy=\"13.500\" r=\"6\"/><circle cx=\"15.500\" cy=\"13.500\" r=\"6\"/><path d=\"M12 8.700a6 6 0 0 1 0 9.600 6 6 0 0 1 0-9.600z\" fill=\"currentColor\" fill-opacity=\".35\" stroke=\"none\"/><path d=\"M12 1.500l.9 1.900 2.100.3-1.500 1.500.3 2.100-1.800-1-1.800 1 .3-2.100L9 3.700l2.100-.3z\" fill=\"currentColor\" stroke=\"none\"/>";
  LINE["identity-crisis"] = "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 3v18\" stroke-dasharray=\"2 2.200\"/><path d=\"M8 9.500h.01M16 9.500h.01M12 16.500c-2 0-3.600-.8-4.500-2.300M12 14.300c1.900 0 3.500.8 4.500 2.300\"/>";
  LINE["top-5"] = "<path d=\"M12 20.500l-7.700-7.600a5 5 0 0 1 7.100-7l.6.6.6-.6a5 5 0 0 1 7.100 7z\"/><text x=\"12\" y=\"15.200\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"7.500\" letter-spacing=\"-.4\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">12</text>";
  LINE["left-on-read"] = "<path d=\"M5 4h14a1.500 1.500 0 0 1 1.500 1.500v9A1.500 1.500 0 0 1 19 16h-7l-4.500 4v-4H5a1.500 1.500 0 0 1-1.500-1.500v-9A1.500 1.500 0 0 1 5 4z\"/><path d=\"M6.500 10.300l2.300 2.300L13.300 8M11.500 12.300l.4.300L16.500 8\"/>";
  LINE["emoji-movie"] = "<rect x=\"3\" y=\"9.500\" width=\"18\" height=\"11.500\" rx=\"1.500\"/><path d=\"M3.200 9.300l-.5-3.100 17.100-3.400.6 3.100zM7.300 5.300l2.300 2.600M12.300 4.300l2.300 2.600\"/><path d=\"M9.500 13.500h.01M14.500 13.500h.01M8.800 16c1.700 2 4.700 2 6.400 0\"/>";
  LINE["full-set"] = "<circle cx=\"7\" cy=\"7\" r=\"4.3\"/><path d=\"M5.6 6h.01M8.4 6h.01M5.500 8.300c.9.9 2.100.9 3 0\"/><circle cx=\"17\" cy=\"7\" r=\"4.3\"/><path d=\"M15.6 6h.01M18.4 6h.01M15.500 8.700h3\"/><circle cx=\"7\" cy=\"17\" r=\"4.3\"/><path d=\"M5.6 16h.01M8.4 16h.01M5.500 19c.9-.9 2.100-.9 3 0\"/><path d=\"M17 21.200s-4.300-2.300-4.300-5.300a2.200 2.200 0 0 1 4.300-.9 2.200 2.200 0 0 1 4.300.9c0 3-4.300 5.300-4.300 5.300z\" fill=\"currentColor\" fill-opacity=\".3\"/>";
  LINE["alt-f4"] = "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 8.500h18M6 6.300h.01M8.500 6.300h.01\"/><path d=\"M9 11.500l6 5.500M15 11.500L9 17\"/>";
  // Someone in the crosshair.
  LINE["hunted"] = "<circle cx=\"12\" cy=\"12\" r=\"8\"/><path d=\"M12 1.500v5M12 17.500v5M1.500 12h5M17.500 12h5\"/><circle cx=\"12\" cy=\"10.300\" r=\"1.500\"/><path d=\"M9.300 15.200a2.700 2.700 0 0 1 5.400 0\"/>";
  // Playing and hours, Snake and the coin flip.
  LINE["snake"] = "<path d=\"M3 20.300h11.300a3.800 3.800 0 0 0 0-7.600H8.500a3.800 3.800 0 0 1 0-7.600H13\" stroke-width=\"2.300\"/><ellipse cx=\"15\" cy=\"5.100\" rx=\"3\" ry=\"2.500\" fill=\"currentColor\"/><path d=\"M18.200 5.100h1.700l1.600-1.300M19.900 5.100l1.600 1.300\" stroke-width=\"1.300\"/>";
  LINE["tails"] = "<ellipse cx=\"12\" cy=\"18\" rx=\"7\" ry=\"2.800\"/><path d=\"M5 14.500c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800\"/><circle cx=\"12\" cy=\"7\" r=\"4.500\"/><path d=\"M10.300 5.600h3.400M12 5.600v3.300\"/>";
  LINE["peaceful-life"] = "<path d=\"M3.500 11.500L12 4l8.500 7.500M6 9.800V20h12V9.800\"/><path d=\"M12 20v-5M12 15c0-2 1.300-3 3.200-3 0 2-1.200 3-3.200 3zM12 16.500c0-1.600-1-2.500-2.700-2.500 0 1.600 1 2.500 2.700 2.500z\"/>";
  LINE["five-more-minutes"] = "<circle cx=\"12\" cy=\"13\" r=\"7.500\"/><path d=\"M12 8.800V13M4 5.500L6.800 3M20 5.500L17.200 3M12 13l2.700 1.700\"/>";
  LINE["nice-run"] = "<circle cx=\"12\" cy=\"13.500\" r=\"8\"/><path d=\"M12 5.500V2.500M9.500 2.500h5M18.500 7l1.500-1.500\"/><text x=\"12\" y=\"16.800\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"8.500\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">69</text>";
  LINE["welcome-back"] = "<path d=\"M13 3.500h6v17h-6\"/><path d=\"M4 12h10.500M10.500 8l4 4-4 4\"/>";
  LINE["one-more-turn"] = "<path d=\"M12 2.500l8.200 4.750v9.500L12 21.500l-8.200-4.750v-9.500z\"/><path d=\"M15.700 12a3.700 3.700 0 1 1-1.200-2.700M15.500 7v2.700h-2.700\"/>";
  LINE["triple-digits"] = "<rect x=\"2.500\" y=\"6\" width=\"19\" height=\"12\" rx=\"2.500\"/><text x=\"12\" y=\"15.300\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"8.800\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">100</text>";
  LINE["honest-work"] = "<path d=\"M8 21.500V3M3.800 3v4.800A2.400 2.400 0 0 0 6.200 10.200h3.600a2.400 2.400 0 0 0 2.400-2.400V3\"/><path d=\"M17.500 21.500V7.500\"/><path d=\"M17.500 7.300c-1.500-1.200-1.500-3.300 0-4.800 1.500 1.500 1.500 3.600 0 4.800zM17.500 12c-2 0-3.200-1.200-3.200-3.200 2 0 3.200 1.200 3.200 3.200zM17.500 12c2 0 3.200-1.200 3.200-3.200-2 0-3.200 1.200-3.200 3.200zM17.500 16.500c-2 0-3.200-1.200-3.200-3.200 2 0 3.200 1.200 3.200 3.200zM17.500 16.500c2 0 3.200-1.200 3.200-3.200-2 0-3.200 1.200-3.200 3.200z\" fill=\"currentColor\" fill-opacity=\".3\"/>";
  LINE["year-of-my-life"] = "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 9.500h18M8 2.500V6M16 2.500V6\"/><path d=\"M12 18.500l-3-2.900a1.900 1.900 0 0 1 2.700-2.700l.3.300.3-.3a1.900 1.900 0 0 1 2.700 2.700z\" fill=\"currentColor\" fill-opacity=\".35\"/>";
  LINE["wrong-button"] = "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 6.500V12\"/><path d=\"M8 7.700a5.700 5.700 0 1 0 8 0\"/>";
  LINE["no-thoughts"] = "<path d=\"M4 14v-2a8 8 0 0 1 16 0v2\"/><rect x=\"2.500\" y=\"13.500\" width=\"4\" height=\"6.500\" rx=\"1.500\"/><rect x=\"17.500\" y=\"13.500\" width=\"4\" height=\"6.500\" rx=\"1.500\"/><path d=\"M9.500 13.500c.6.700 1.400.7 2 0M13 13.500c.6.700 1.400.7 2 0M10.500 17c1 .8 2 .8 3 0\"/>";
  // Witness Protection: a hat pulled down, dark glasses. Rebrand: a name tag, rewritten. 3 AM Thoughts: a message under the moon.
  LINE["witness-protection"] = "<path d=\"M2.5 10.5h19\"/><path d=\"M6 10.5l1.5-5.5c.3-1 1-1.5 2-1.2L12 4.6l2.5-.8c1-.3 1.7.2 2 1.2l1.5 5.5\"/><circle cx=\"8\" cy=\"15.5\" r=\"2.6\" fill=\"currentColor\" fill-opacity=\".35\"/><circle cx=\"16\" cy=\"15.5\" r=\"2.6\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M10.6 15.2h2.8M5.4 15h-2M18.6 15h2\"/>";
  LINE["rebrand"] = "<rect x=\"2.5\" y=\"6.5\" width=\"15\" height=\"11\" rx=\"2\"/><path d=\"M2.5 10h15\"/><path d=\"M6 13.8h5\" stroke-dasharray=\"1.4 1.4\"/><path d=\"M15 19.5l6-6-1.8-1.8-6 6-.5 2.3z\"/>";
  LINE["three-am"] = "<path d=\"M4 6h11a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 15 16H9l-3.5 3v-3H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 6z\"/><path d=\"M6 11h.01M9.5 11h.01M13 11h.01\"/><path d=\"M21.5 7.5a3.6 3.6 0 1 1-3.9-4.8 2.8 2.8 0 0 0 3.9 4.8z\"/>";
  // What next?: Fate Accepted (the pointer
  // over a tick).
  LINE["fate-accepted"] = "<path d=\"M9.5 2h5L12 5.5z\" fill=\"currentColor\" fill-opacity=\".35\"/><circle cx=\"12\" cy=\"14\" r=\"7.5\"/><path d=\"M8.5 14l2.5 2.5 4.5-5\"/>";
  // Iron Will (a shield on the wheel's pointer), Window Shopping (a price tag and a heart), Peer Pressure (two people, one
  // pushing), Last Mile (a flag at the end of a road), DJ (a record and a note).
  LINE["iron-will"] = "<path d=\"M12 2.5l7.5 3v5.5c0 5-3.3 8.6-7.5 10.5C7.8 19.6 4.5 16 4.5 11V5.5z\"/><path d=\"M9 9.5h6L12 14z\" fill=\"currentColor\" fill-opacity=\".35\"/>";
  LINE["window-shopping"] = "<path d=\"M3 12.2V4.5A1.5 1.5 0 0 1 4.5 3h7.7l9 9-9.2 9.2z\"/><circle cx=\"7.5\" cy=\"7.5\" r=\"1.4\"/><path d=\"M12.3 16.2l-2.6-2.5a1.5 1.5 0 0 1 2.1-2.2l.5.5.5-.5a1.5 1.5 0 0 1 2.1 2.2z\" fill=\"currentColor\" fill-opacity=\".35\"/>";
  LINE["peer-pressure"] = "<circle cx=\"8\" cy=\"6.5\" r=\"2.5\"/><circle cx=\"16.5\" cy=\"6.5\" r=\"2.5\"/><path d=\"M3.5 20.5v-3.5a4.5 4.5 0 0 1 9 0v3.5M14 11.5c2.7.2 5 2.4 5 5.2v3.8\"/><path d=\"M11.5 13.5h5M14.5 11.5l2 2-2 2\"/>";
  LINE["last-mile"] = "<path d=\"M3 21.5L9 3.5M21 21.5L15 3.5M12 6v2.5M12 12v2.5M12 18v3\"/><path d=\"M15.5 2.5v6\"/><path d=\"M15.5 2.5h5l-1.3 1.6 1.3 1.6h-5\" fill=\"currentColor\" fill-opacity=\".35\"/>";
  LINE["dj"] = "<circle cx=\"10\" cy=\"13\" r=\"8\"/><circle cx=\"10\" cy=\"13\" r=\"2.5\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M10 7.5a5.5 5.5 0 0 1 5.5 5.5\"/><path d=\"M19.5 2.5v6.2\"/><circle cx=\"18\" cy=\"9\" r=\"1.6\" fill=\"currentColor\"/><path d=\"M19.5 2.5l2.5 1\"/>";
  // The Play pages' and the library's, the flame's mail, and the last of the 333.
  LINE["youve-got-mail"] = "<rect x=\"2.5\" y=\"5\" width=\"19\" height=\"14\" rx=\"2\"/><path d=\"M3.200 6.200L9 11.200M20.800 6.200L15 11.200M3.200 18L8 13.800M20.800 18L16 13.800\"/><g transform=\"translate(5.500 4.800) scale(.54)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\" fill=\"currentColor\" stroke=\"none\"/></g>";
  LINE["first-try"] = "<path d=\"M9.300 18.500h5.400M10.300 21.500h3.400\"/><path d=\"M12 2.500a6.500 6.500 0 0 0-3.900 11.700c.7.500 1.200 1.300 1.200 2.200v2.100h5.400v-2.100c0-.9.500-1.700 1.200-2.200A6.500 6.500 0 0 0 12 2.500z\" fill=\"currentColor\" fill-opacity=\".25\"/><path d=\"M10.800 7.300l1.600-1.100v5.600\"/>";
  LINE["eagle-eye"] = "<path d=\"M2.500 14S6 8.500 12 8.500s9.500 5.500 9.500 5.500-3.500 5.500-9.500 5.500S2.500 14 2.500 14z\"/><circle cx=\"12\" cy=\"14\" r=\"3\" fill=\"currentColor\" fill-opacity=\".35\"/><circle cx=\"12\" cy=\"14\" r=\".9\" fill=\"currentColor\"/><path d=\"M2.800 7.500L9.800 4.200M21.200 7.500l-7-3.300\"/>";
  LINE["higher-ground"] = "<path d=\"M2 20.500L9 9.500l3.700 5.600 2.600-3.600 6.700 9z\" fill=\"currentColor\" fill-opacity=\".25\"/><path d=\"M9 9.500V2.500l5.500 2L9 6.500\"/>";
  LINE["s-tier"] = "<rect x=\"2.500\" y=\"2.500\" width=\"8\" height=\"8\" rx=\"1.500\" fill=\"currentColor\" fill-opacity=\".3\"/><path d=\"M7.900 5.100c-.6-.8-2.900-.8-2.900.4 0 1.400 3 .7 3 2.100 0 1.200-2.400 1.200-3 .3\"/><path d=\"M13.500 6.500h8M2.500 14.500h4M9.500 14.500h9M2.500 19.500h4M9.500 19.500h6\"/>";
  LINE["half-evil"] = "<circle cx=\"12\" cy=\"14\" r=\"7.500\"/><path d=\"M12 6.500a7.500 7.500 0 0 0 0 15z\" fill=\"currentColor\" fill-opacity=\".4\"/><path d=\"M5.800 9.700C3.900 8 3.300 5.500 3.900 3c2.100.3 4.100 1.700 5.100 4\" fill=\"currentColor\" fill-opacity=\".4\"/><ellipse cx=\"17\" cy=\"4\" rx=\"4\" ry=\"1.600\"/><path d=\"M8 11.500l2 1.200M15 12v1.200M9 17.200c2 1.400 4 1.400 6 0\"/>";
  LINE["dust-collector"] = "<path d=\"M2.500 21h19\"/><rect x=\"3.500\" y=\"9\" width=\"4\" height=\"12\" rx=\".8\"/><rect x=\"7.500\" y=\"11.500\" width=\"3.500\" height=\"9.500\" rx=\".8\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M12.300 13l3.300-1 2.700 8.500-3.300.5z\"/><path d=\"M21.500 2.500h-10M21.500 2.500V13M21.500 2.500l-7 7M14.500 2.500c.1 2.200.8 3.600 2 4.900 1.200 1.300 2.800 2 5 2.100\" stroke-width=\"1.300\"/>";
  LINE["hot-take"] = "<path d=\"M4 3h16a1.500 1.500 0 0 1 1.500 1.500v11.500a1.500 1.500 0 0 1-1.500 1.500h-8L7.500 21.500v-4H4A1.500 1.500 0 0 1 2.500 16V4.500A1.500 1.500 0 0 1 4 3z\"/><g transform=\"translate(4.800 2.300) scale(.6)\"><path d=\"M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.6 3-5.3 3.5-9.3 2.5 1.6 3.6 3.6 3.8 6 1-1 1.6-2.3 1.7-3.7 2.3 2 4 4.4 4 7 0 3.6-2.6 6.2-6.5 6.2z\" fill=\"currentColor\" stroke=\"none\"/></g>";
  // The chats'.
  LINE["you-there"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><path d=\"M9.8 8.2a2.2 2.2 0 1 1 3.3 1.9c-.7.4-1.1.8-1.1 1.5\"/><path d=\"M12 13.4v.1\" stroke-width=\"2.2\"/>";
  LINE["group-chat"] = "<path d=\"M4 3h9.5A1.5 1.5 0 0 1 15 4.5v5a1.5 1.5 0 0 1-1.5 1.5H8l-3 2.8V11H4a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 4 3z\"/><path d=\"M17.5 8.5H20a1.5 1.5 0 0 1 1.5 1.5v5.5A1.5 1.5 0 0 1 20 17h-1v3.2L15.6 17H11a1.5 1.5 0 0 1-1.5-1.5V14\" /><path d=\"M6 7h.01M8.8 7h.01M11.6 7h.01\" stroke-width=\"2.2\"/>";
  LINE["avengers-assemble"] = "<path d=\"M12 7.2l1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5z\" fill=\"currentColor\" fill-opacity=\".35\"/><circle cx=\"12\" cy=\"3\" r=\"1.7\"/><circle cx=\"20\" cy=\"7.5\" r=\"1.7\"/><circle cx=\"20\" cy=\"16.5\" r=\"1.7\"/><circle cx=\"12\" cy=\"21\" r=\"1.7\"/><circle cx=\"4\" cy=\"16.5\" r=\"1.7\"/><circle cx=\"4\" cy=\"7.5\" r=\"1.7\"/>";
  LINE["its-a-date"] = "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"2\"/><path d=\"M3.5 9.5h17M8 2.8v4M16 2.8v4\"/><path d=\"M12 17.8s-3.2-1.8-3.2-3.9a1.6 1.6 0 0 1 3.2-.6 1.6 1.6 0 0 1 3.2.6c0 2.1-3.2 3.9-3.2 3.9z\" fill=\"currentColor\" fill-opacity=\".45\"/>";
  LINE["show-and-tell"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><path d=\"M9.3 6.8h5.4v2.4a2.7 2.7 0 0 1-5.4 0z\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M9.3 7.5H7.8c0 1.5.6 2.3 1.7 2.5M14.7 7.5h1.5c0 1.5-.6 2.3-1.7 2.5M12 12v1.6M10.3 13.7h3.4\"/>";
  LINE["long-time-no-see"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><circle cx=\"12\" cy=\"10\" r=\"3.9\"/><path d=\"M12 7.8V10l1.6 1\"/>";
  LINE["one-letter"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><path d=\"M10 6.8v6.4M14 6.8l-3.8 3.6M11.4 9.4l2.9 3.8\" stroke-width=\"2\"/>";
  // A boss, and two more of the chats'.
  LINE["final-boss"] = "<path d=\"M7.5 7.5C4.5 7.5 3 5.5 3 2.5c1.5 1.8 3.5 2 5.8 2.3M16.5 7.5c3 0 4.5-2 4.5-5-1.5 1.8-3.5 2-5.8 2.3\"/><path d=\"M12 4.5c-4 0-6.5 2.8-6.5 6.5 0 2.3 1 3.9 2.5 4.9V19h8v-3.1c1.5-1 2.5-2.6 2.5-4.9 0-3.7-2.5-6.5-6.5-6.5z\" fill=\"currentColor\" fill-opacity=\".18\"/><path d=\"M8.3 10l2.7 1.3c0 1.5-2.5 1.7-2.7-1.3zM15.7 10L13 11.3c0 1.5 2.5 1.7 2.7-1.3z\" fill=\"currentColor\"/><path d=\"M10.7 19v-2.3M13.3 19v-2.3M8 21.5h8\"/>";
  LINE["comedy-gold"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><path d=\"M7.8 8.3l2 .9-2 .9M16.2 8.3l-2 .9 2 .9\"/><path d=\"M8.8 11.5h6.4c-.3 1.9-1.5 2.9-3.2 2.9s-2.9-1-3.2-2.9z\" fill=\"currentColor\" fill-opacity=\".45\"/><path d=\"M12 6V5.9\" stroke=\"none\"/>";
  LINE["gentle-reminder"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><path d=\"M8.8 12.2c.8-.7 1-1.5 1-2.7a2.2 2.2 0 0 1 4.4 0c0 1.2.2 2 1 2.7z\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M11.3 14h1.4M6.7 7.3c-.5.9-.6 1.8-.4 2.8M17.3 7.3c.5.9.6 1.8.4 2.8\"/>";
  // The funny ones.
  LINE["read-and-agree"] = "<path d=\"M9 3h8.5l3 3v13.5A1.5 1.5 0 0 1 19 21H9a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 9 3z\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M11 13.2l2.2 2.3 4-4.7\" stroke-width=\"2\"/><path d=\"M11 7h4M1.8 8h3M1 12h3.8M1.8 16h3\"/>";
  LINE["skill-issue"] = "<path d=\"M7.5 6.5h9a5 5 0 0 1 4.9 6l-.7 3.7a2.5 2.5 0 0 1-4.3 1.2L14.3 15H9.7l-2.1 2.4a2.5 2.5 0 0 1-4.3-1.2l-.7-3.7a5 5 0 0 1 4.9-6z\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M6.8 9.3l2 2M8.8 9.3l-2 2M15.2 9.3l2 2M17.2 9.3l-2 2M10.3 13.2c1-.9 2.4-.9 3.4 0\"/>";
  LINE["task-failed"] = "<rect x=\"2.5\" y=\"4\" width=\"19\" height=\"16\" rx=\"1.8\"/><path d=\"M2.5 8.2h19M17 6.1h.01M19 6.1h.01\"/><path d=\"M5.8 11.5l4 4.5M9.8 11.5l-4 4.5M13.3 14l1.9 2 3.3-4.3\" stroke-width=\"2\"/>";
  LINE["big-brain"] = "<path d=\"M12 5.2C11.3 3.3 8.7 2.9 7.7 4.7 5.5 4.5 4.3 6.5 5 8.2 2.9 9 2.7 12 4.5 13c-.5 2.2 1.5 3.9 3.3 3.4.7 1.8 3.4 1.9 4.2.1z\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M12 5.2c.7-1.9 3.3-2.3 4.3-.5 2.2-.2 3.4 1.8 2.7 3.5 2.1.8 2.3 3.8.5 4.8.5 2.2-1.5 3.9-3.3 3.4-.7 1.8-3.4 1.9-4.2.1z\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M8 8c1.3-.1 2 .6 2 1.8M7.5 13c.3-1.2 1.2-1.7 2.3-1.5M16 8c-1.3-.1-2 .6-2 1.8M16.5 13c-.3-1.2-1.2-1.7-2.3-1.5M9 21h6M12 18.5V21\"/>";
  LINE["crickets"] = "<circle cx=\"13.5\" cy=\"12\" r=\"7.3\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M7 9.5c4-3 10-1.5 12.8 5M8 17c1-5 6-9.5 11.5-9M13 4.7c-4 4-3.5 11 1.5 14.5M6.5 13.5c4 2.5 9.5 2 13.8-2.3M10 6c5 .5 8.5 5 7.5 11.5\" stroke-width=\"1.3\"/><path d=\"M1.5 9h2.5M1 13h2.8M2 17h3M4 21.5h17\"/>";
  LINE["still-refundable"] = "<path d=\"M5 2.8l2 1.4 2.3-1.4L11.7 4.2 14 2.8l2 1.4V12M5 2.8v18.4l2-1.4 2.3 1.4 1.7-1\" /><path d=\"M8 8h5M8 11.5h3\"/><path d=\"M13.5 17.5a4 4 0 1 1 1.2 2.8\" /><path d=\"M12 15.3l1.5 2.4 2.4-1.3M17.5 15.7v1.9l1.3.8\" stroke-width=\"1.4\"/>";
  LINE["its-complicated"] = "<path d=\"M12 20.5C6.5 16.8 3 13.3 3 9.2A4.7 4.7 0 0 1 12 7a4.7 4.7 0 0 1 9 2.2c0 4.1-3.5 7.6-9 11.3z\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M12 7l-2 3.2 3.5 2L11.3 15.5\"/><path d=\"M15.8 3.5c.5-1.3 2-1.8 3-1M6 2.5c1-.6 2.4 0 2.7 1.2\" stroke-width=\"1.3\"/>";
  LINE["six-seven"] = "<path d=\"M5 9V2.8M2.7 5L5 2.7 7.3 5M19 15v6.2M16.7 19l2.3 2.3 2.3-2.3\"/><text x=\"12\" y=\"16.2\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"12\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">67</text>";
  LINE["you-died"] = "<path d=\"M5.5 20V10a6.5 6.5 0 0 1 13 0v10\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M2.5 20.5h19\"/><text x=\"12\" y=\"10.8\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"5.2\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">RIP</text><text x=\"12\" y=\"17.3\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"6.2\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">×99</text>";
  LINE["perfectly-balanced"] = "<path d=\"M12 3v17.5M7.5 20.5h9M4.5 6.5h15\"/><path d=\"M4.5 6.5L1.8 13h5.4zM19.5 6.5L16.8 13h5.4z\" stroke-width=\"1.3\"/><path d=\"M1.8 13a2.7 2.7 0 0 0 5.4 0zM16.8 13a2.7 2.7 0 0 0 5.4 0z\" fill=\"currentColor\"/><circle cx=\"12\" cy=\"3.5\" r=\"1\" fill=\"currentColor\"/>";
  LINE["never-again"] = "<path d=\"M5 11.5l1.2 9.5h11.6L19 11.5\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M3.5 11.5h17M9.7 14.5l.4 3.7M14.3 14.5l-.4 3.7\"/><g transform=\"rotate(-14 12 6)\"><path d=\"M9 3.2h6a2.7 2.7 0 0 1 2.7 3l-.3 2a1.4 1.4 0 0 1-2.4.7l-1-1.2h-4l-1 1.2a1.4 1.4 0 0 1-2.4-.7l-.3-2A2.7 2.7 0 0 1 9 3.2z\" fill=\"currentColor\" fill-opacity=\".45\" stroke-width=\"1.4\"/></g>";
  LINE["too-many-tabs"] = "<path d=\"M2.5 21v-9.5h13V21z\" fill=\"currentColor\" fill-opacity=\".25\"/><path d=\"M2.5 14.3h13M4.8 12.9h.01M5.3 11.5V8.7h13v9.3h-2.8M8.3 8.7V5.8h13v9.3h-3M11 5.8V3h11.5v8\"/>";
  LINE["working-from-home"] = "<path d=\"M4.5 15.5v-10A1.5 1.5 0 0 1 6 4h12a1.5 1.5 0 0 1 1.5 1.5v10z\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M2 15.5h20l-1.2 3.3a1.5 1.5 0 0 1-1.4 1H4.6a1.5 1.5 0 0 1-1.4-1z\"/><path d=\"M9.7 6.5h4.6v2.3a2.3 2.3 0 0 1-4.6 0z\" fill=\"currentColor\"/><path d=\"M9.7 7H8.2c0 1.4.6 2.2 1.7 2.3M14.3 7h1.5c0 1.4-.6 2.2-1.7 2.3M12 11.2v1.6M10.3 13h3.4\" stroke-width=\"1.3\"/>";
  LINE["pspspsps"] = "<path d=\"M5 20.5c-1.6-1.3-2.3-3.2-2.3-5.5L3.3 5.5l4.2 3a11 11 0 0 1 7 0l4.2-3 .6 9.5c0 2.3-.7 4.2-2.3 5.5a10.5 10.5 0 0 1-12 0z\" fill=\"currentColor\" fill-opacity=\".2\"/><path d=\"M7.8 13v1.3M14.2 13v1.3\" stroke-width=\"2.2\"/><path d=\"M10.3 16.3h1.4L11 17.2zM11 17.2c-.3 1.2-1.8 1.4-2.4.5M11 17.2c.3 1.2 1.8 1.4 2.4.5M5 16.5l-3.5-.4M5 18l-3 .8M17 16.5l3.5-.4M17 18l3 .8\" stroke-width=\"1.2\"/>";
  LINE["need-to-talk"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><circle cx=\"11.3\" cy=\"11.3\" r=\"3.1\" fill=\"currentColor\"/><path d=\"M13.3 9l1.3-1.3c.8-.8 1.7-.3 1.9.5\" stroke-width=\"1.4\"/><path d=\"M17.8 6.2v.01M18.3 8.6v.01M15.6 5.9v.01\" stroke-width=\"1.5\"/>";
  LINE["yelling"] = "<path d=\"M12 2l2 2.6 3-1.7.6 3.2 3.7-.3-1.3 3.2 3 1.9-3 2 1.2 3.4-3.7-.4-.9 3-3.1-1.7L9 21.5l-1-4-3.4.7.7-3.2-3.3-1.3 2.5-2.6L2.2 8l3.6-.3-.2-3.6 3.3 1.2z\" fill=\"currentColor\" fill-opacity=\".15\"/><text x=\"12\" y=\"14.8\" font-size=\"8.5\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">AA</text>";
  LINE["grammar-police"] = "<path d=\"M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4h-2A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z\"/><path d=\"M12 6.3v7.4M8.8 8.1l6.4 3.7M15.2 8.1l-6.4 3.7\" stroke-width=\"2.2\"/>";
  LINE["long-distance"] = "<path d=\"M6.3 12.5C3.8 10.8 2 9 2 6.9a2.2 2.2 0 0 1 4.3-.8 2.2 2.2 0 0 1 4.3.8c0 2.1-1.8 3.9-4.3 5.6z\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M15 14.5h4.5a2.2 2.2 0 0 1 2.2 2.5l-.4 2.5a1.2 1.2 0 0 1-2.1.5l-.7-.9h-2.5l-.7.9a1.2 1.2 0 0 1-2.1-.5l-.4-2.5a2.2 2.2 0 0 1 2.2-2.5z\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M6.3 15.5v.5c0 2 1.2 3 3 3M14 5.5c2.2 0 3.5 1.2 3.5 3.3v2\" stroke-dasharray=\"1.5 2.8\"/>";
  LINE["beast"] = "<circle cx=\"12\" cy=\"12\" r=\"10\" fill=\"currentColor\" fill-opacity=\".12\"/><path d=\"M12.0 21.0L6.7 4.7L20.6 14.8L3.4 14.8L17.3 4.7z\" stroke-width=\"1.5\"/>";
  LINE["beta-tester"] = "<path d=\"M9 2.5h6M10 2.5v6.3L4.3 18a2.3 2.3 0 0 0 2 3.5h11.4a2.3 2.3 0 0 0 2-3.5L14 8.8V2.5\"/><path d=\"M7.3 14.5h9.4l2 3.6a1.5 1.5 0 0 1-1.3 2.2H6.6a1.5 1.5 0 0 1-1.3-2.2z\" fill=\"currentColor\" fill-opacity=\".45\" stroke=\"none\"/><path d=\"M10 17.5h.01M13.5 16.5h.01M12 11.5h.01\" stroke-width=\"2\"/>";
  LINE["sound-check"] = "<rect x=\"8.5\" y=\"2.5\" width=\"7\" height=\"11.5\" rx=\"3.5\" fill=\"currentColor\" fill-opacity=\".25\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v4M8.5 21.5h7M8.5 7h2.5M8.5 9.8h2.5\"/><path d=\"M2.3 5.5c-.5 1.8-.5 3.5 0 5.3M21.7 5.5c.5 1.8.5 3.5 0 5.3\" stroke-width=\"1.4\"/>";
  LINE["part-time"] = "<rect x=\"2.5\" y=\"7.5\" width=\"19\" height=\"13\" rx=\"2\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M8.5 7.5V5.3A1.3 1.3 0 0 1 9.8 4h4.4a1.3 1.3 0 0 1 1.3 1.3v2.2M6.7 14h3.6M8.5 12.2v3.6M14.7 15h.01M17 13h.01\"/>";
  LINE["wasd"] = "<rect x=\"8.7\" y=\"3.5\" width=\"6.6\" height=\"7.4\" rx=\"1.5\" fill=\"currentColor\" fill-opacity=\".4\"/><rect x=\"1.5\" y=\"12.6\" width=\"6.6\" height=\"7.4\" rx=\"1.5\"/><rect x=\"8.7\" y=\"12.6\" width=\"6.6\" height=\"7.4\" rx=\"1.5\"/><rect x=\"15.9\" y=\"12.6\" width=\"6.6\" height=\"7.4\" rx=\"1.5\"/><text x=\"12\" y=\"8.9\" font-size=\"4.8\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">W</text><text x=\"4.8\" y=\"18\" font-size=\"4.8\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">A</text><text x=\"12\" y=\"18\" font-size=\"4.8\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">S</text><text x=\"19.2\" y=\"18\" font-size=\"4.8\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">D</text>";
  LINE["question-mark"] = "<circle cx=\"10\" cy=\"14\" r=\"7.8\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M7.3 13.8v.6M12.7 13.8v.6\" stroke-width=\"2.2\"/><path d=\"M5.8 11.8h2.7M11.3 10.3l2.8-1M7.8 18l4.4-.8\"/><text x=\"20\" y=\"9.5\" font-size=\"10.5\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">?</text>";
  LINE["smooth-operator"] = "<path d=\"M12 11.5C8.8 9.3 6.8 7.3 6.8 5a2.8 2.8 0 0 1 5.2-1.4A2.8 2.8 0 0 1 17.2 5c0 2.3-2 4.3-5.2 6.5z\" fill=\"currentColor\" fill-opacity=\".45\"/><rect x=\"2\" y=\"13.5\" width=\"20\" height=\"8\" rx=\"1.8\" fill=\"currentColor\" fill-opacity=\".12\"/><path d=\"M5.3 16.2l1.3 1.2-1.3 1.2M9.3 16.3h9M9.3 18.8h5.5\" stroke-width=\"1.4\"/>";
  LINE["pi"] = "<path d=\"M12 3a9 9 0 1 0 9 9\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M12 3v3.3M21 12h-3.3\"/><path d=\"M15 2.5a9 9 0 0 1 6.5 6.5L15 9z\" fill=\"currentColor\" fill-opacity=\".45\"/><path d=\"M7 10.8h8M9.3 10.8v5.7M12.8 10.8v4.2c0 1 .6 1.5 1.7 1.4\" stroke-width=\"2\"/>";
  LINE["time-lord"] = "<path d=\"M7.5 7L6.5 2l3 2L12 1.5 14.5 4l3-2-1 5z\" fill=\"currentColor\" fill-opacity=\".45\"/><circle cx=\"12\" cy=\"14.8\" r=\"7.2\" fill=\"currentColor\" fill-opacity=\".15\"/><path d=\"M12 10.8v4l2.7 1.7\" stroke-width=\"2\"/>";
  const FEAT_LINE = {
    "time-lord": "time-lord",
    "farm-work": "honest-work", "wasd": "wasd", "question-mark": "question-mark", "smooth-operator": "smooth-operator", "pi": "pi",
    "yelling": "yelling", "grammar-police": "grammar-police", "long-distance": "long-distance", "beast": "beast", "beta-tester": "beta-tester", "sound-check": "sound-check",
    "too-many-tabs": "too-many-tabs", "working-from-home": "working-from-home", "pspspsps": "pspspsps", "need-to-talk": "need-to-talk",
    "read-and-agree": "read-and-agree", "skill-issue": "skill-issue", "task-failed": "task-failed", "big-brain": "big-brain", "crickets": "crickets", "still-refundable": "still-refundable", "its-complicated": "its-complicated", "six-seven": "six-seven", "you-died": "you-died", "perfectly-balanced": "perfectly-balanced", "never-again": "never-again",
    "final-boss": "final-boss", "comedy-gold": "comedy-gold", "gentle-reminder": "gentle-reminder",
    "you-there": "you-there", "group-chat": "group-chat", "avengers-assemble": "avengers-assemble", "its-a-date": "its-a-date", "show-and-tell": "show-and-tell", "long-time-no-see": "long-time-no-see", "one-letter": "one-letter",
    "first-try": "first-try", "eagle-eye": "eagle-eye", "higher-ground": "higher-ground", "s-tier": "s-tier", "hot-take": "hot-take", "dust-collector": "dust-collector", "youve-got-mail": "youve-got-mail", "half-evil": "half-evil",
    "you-bored": "bored",
    "wink-wink": "wink-wink", "rise-and-shine": "rise-and-shine", "handle-with-care": "handle-with-care", "old-flame": "old-flame",
    "fus-ro-dah": "fus-ro-dah", "under-pressure": "under-pressure", "lights-out": "lights-out", "fireborn": "fireborn",
    "you-spin-me-round": "question",   // (a question mark, even unlocked: the secret stays a secret)
    "iron-will": "iron-will",
    "window-shopping": "window-shopping",
    "peer-pressure": "peer-pressure",
    "last-mile": "last-mile",
    "dj": "dj",
    "fate-accepted": "fate-accepted",
    "witness-protection": "witness-protection",
    "rebrand": "rebrand",
    "three-am-thoughts": "three-am",
    "snake": "snake",
    "tails": "tails",
    "peaceful-life": "peaceful-life",
    "five-more-minutes": "five-more-minutes",
    "nice-run": "nice-run",
    "welcome-back": "welcome-back",
    "one-more-turn": "one-more-turn",
    "triple-digits": "triple-digits",
    "honest-work": "part-time",
    "year-of-my-life": "year-of-my-life",
    "wrong-button": "wrong-button",
    "no-thoughts": "no-thoughts",
    "hunted": "hunted",
    "i-got-you": "i-got-you",
    "player-2": "player-2",
    "better-together": "better-together",
    "identity-crisis": "identity-crisis",
    "top-5": "top-5",
    "left-on-read": "left-on-read",
    "emoji-movie": "emoji-movie",
    "full-set": "full-set",
    "alt-f4": "alt-f4",
    "companionship": "companionship",
    "dear-hunter": "dear-hunter",
    "pen-pals": "pen-pals",
    "good-sport": "good-sport",
    "first-gg": "first-gg",
    "thx-u2": "thx-bubbles",
    "conversation-starter": "conversation-starter",
    "ghost-mode": "ghost-mode",
    "caught-you": "caught-you",
    "doomscroller": "doomscroller",
    "new-phone": "new-phone",
    "its-really-me": "its-really-me",
    "fan-mail": "fan-mail",
    "trophy-cabinet": "trophy-cabinet",
    "zero-to-hero": "zero-to-hero",
    "hall-of-fame": "hall-of-fame",
    "mixed-feelings": "mixed-feelings",
    "next-door": "next-door",
    "overkill": "overkill",
    "return-address": "return-address",
    "dont-press": "dont-press",
    "just-right": "just-right",
    "set-complete": "set-complete",
    "franchise-fan": "franchise-fan",
    "moving-target": "moving-target",
    "time-traveller": "time-traveller",
    "day-one": "day-one",
    "necromancer": "necromancer",
    "pile-of-shame": "pile-of-shame",
    "glass-half-full": "glass-half-full",
    "matchmaker": "matchmaker",
    "tourist": "tourist",
    "underdog": "underdog",
    "dethroned": "dethroned",
    "friday-13": "friday-13",
    "hello-there": "hello-there",
    "imposter": "imposter",
    "im-back-baby": "im-back-baby",
    "friday-hunter": "friday-hunter",
    "is-anyone-there": "is-anyone-there",
    "touch-grass": "grass",
    "weekend-off": "weekend",
    "quality-time": "gamepadheart",
    "first-hunt": "search",
    "know-thyself": "heart",
    "collector": "stack",
    "rival": "versus",
    "lurker": "bars",
    "regular": "calendar",
    "show-off": "camera",
    "night-owl": "owl",
    "among-friends": "people",
    "curious": "cursor",
    "grinder": "cursor-fire",
    "nice": "cursor-69",
    "among-the-best": "pennant",
    "very-best": "crown",
    "group-activity": "crowd",
    "credits": "pen",
    "meow": "cat",
    "perfectionist": "star",
    "perfectionist-2": "star",
    "perfectionist-3": "hundred",
    "collector-2": "stack",
    "collector-3": "stack",
    "jack-of-all-trades-2": "toolbox",
    "jack-of-all-trades-3": "toolbox",
    "full-house": "full-house",
    "needle": "needle",
    "addict": "gamepad",
    "fresh-unlock": "sparkle",
    "weekend-warrior": "flame",
    "on-fire": "flame-hot",
    "grand-collector": "map",
    "champion": "trophy-star",
    "podium": "medal",
    "one-of-us": "crowd-you",
    "together": "pair",
    "fine-print": "scroll",
    "picking-favorites": "pin",
    "patience": "hourglass",
    "self-love": "mirror-heart",
    "redacted": "redacted",
    "thank-you": "letter",
    "ho-ho-ho": "tree",
    "new-year": "firework",
    "early-adopter": "seedling",
    "anniversary": "cake-one",
    "long-haul": "long-haul",
    "so-close": "so-close",
    "globetrotter": "globe",
    "speedrun": "stopwatch-flag",
    "balanced-diet": "apple",
    "night-shift": "night-shift",
    "jack-of-all-trades": "toolbox",
    "commitment-issues": "commitment",
    "tutorial-expert": "tutorial",
    "alpha-omega": "alpha-omega",
    "sequel-hunter": "sequel",
    "mastered-remaster": "remaster",
    "all-year-round": "calendar-seasons",
    "library-card": "library-card",
    "main-character": "spotlight",
    "two-weeks-notice": "two-weeks",
    "free-trial": "tag-clock",
    "loyal": "calendar-heart",
    "speed-freak": "speed",
    "one-more-run": "dice",
    "nemesis": "nemesis",
    "summer-sale": "summer-sale",
    "squad-goals": "squad",
    "nice-try": "terminal",
    "blind": "glasses",
    "insomniac": "insomniac",
    "keyboard-warrior": "keyboard",
    "group-effort": "group-effort",
    "photographic-memory": "brain",
    "trusted-dealer": "cards",
    "patient-gamer": "snail",
    "full-stack": "stack64",
    "sixty-six-days": "blade66",
    "biome-hopper": "biomes",
    "window-shopper": "shooting-star",
    "offline-mode": "no-signal",
    "new-game-plus": "ng-plus",
    "pixel-perfect": "pixel-heart",
    "early-bird": "sunrise",
    "free-spirit": "kite",
    "castaway": "castaway",
    "butterfly-effect": "butterfly",
    "instant-classic": "instant-classic",
    "birthday-gift": "birthday-cake",
    "second-opinion": "two-tabs",
    "echo": "echo",
    "pong": "pong",
    "gravity": "gravity",
    "great-minds": "great-minds",
    "generation-gap": "generation-gap",
    "snowball": "snowball",
    "achievement-diet": "diet",
    "morning-coffee": "coffee",
    "night-vision": "goggles",
    "quick-draw": "quick-draw",
    "kindred-spirits": "kindred",
    "far-lands": "far-lands",
    "short-king": "short-king",
    "simulation-theory": "simulation",
    "bundle-victim": "bundles",
    "big-spender": "moneybag",
    "old-faithful": "faithful",
    "second-chance": "second-chance",
    "second-screen": "second",
    "sync-or-swim": "sync-swim",
    "target-acquired": "target-star",
    "called-it": "called-it",
    "silent-night": "moon-zz",
    "dear-diary": "diary",
    "do-not-disturb": "bell-off",
    "shiny-hunter": "gem",
    "full-spectrum": "prism",
    "overtime": "stopwatch-plus",
    "right-click": "mouse-right",
    "paper-trail": "printer",
    "leet": "clock-1337",
    "plus-one": "person-plus",
    "ice-breaker": "ice-cube",
    "inner-circle": "ring-of-friends",
    "neighbourly": "two-houses",
    "welcome-wagon": "open-door",
    "recruiter": "link-plus",
    "cheerleader": "megaphone",
    "high-five": "high-five",
  };

  /** The drawn ones: what each refers to, then the drawing. */
  const DRAWN = {
    "cookie-clicker": ["Cookie Clicker", "<circle class=\"a\" cx=\"15\" cy=\"15\" r=\"11\"/><path class=\"s\" d=\"M10.5 10a1.5 1.5 0 1 0 0 .1zM17 8.5a1.3 1.3 0 1 0 0 .1zM19.5 15a1.5 1.5 0 1 0 0 .1zM11 17.5a1.3 1.3 0 1 0 0 .1zM15.5 21a1.3 1.3 0 1 0 0 .1z\"/><path d=\"M21 19l7 3-3 1.2L23.8 26z\"/>"],
    "over-9000": ["Dragon Ball Z", "<path class=\"a\" d=\"M4 15.5L6 8l3 4 2-6.5 2.5 5L16 3l2.5 7.5 2.5-5 2 6.5 3-4 2 7.5z\"/><text x=\"16\" y=\"23.5\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"11.5\" font-weight=\"900\" font-style=\"italic\" letter-spacing=\"-.5\" fill=\"currentColor\" stroke=\"none\">9000</text><path d=\"M3 27.5h26M8 30h16\"/>"],
    "baby-steps": ["What About Bob?", "<path class=\"a\" d=\"M9 4c2.5 0 3.5 2.5 3.5 5.5S11.5 15 9.5 15 6 12.5 6 9.5 6.5 4 9 4z\"/><path d=\"M7 17.5h4.5v2a2.2 2.2 0 0 1-4.5 0z\"/><path class=\"a\" d=\"M22 11c2.5 0 3.5 2.5 3.5 5.5S24.5 22 22.5 22 19 19.5 19 16.5s.5-5.5 3-5.5z\"/><path d=\"M20 24.5h4.5v2a2.2 2.2 0 0 1-4.5 0z\"/>"],
    "fight-club": ["Fight Club", "<path class=\"s\" d=\"M9.8 12.5C8.8 8 11 4 16 3.6c5-.3 7.4 3.4 6.4 8.4l-1.2-3-1 2.2-1.6-3-1.3 2.4-1.5-3-1.5 2.6-1.4-2.4-1.3 2.6z\"/><path d=\"M10.5 12c0 5 2.4 8 5.5 8s5.5-3 5.5-8\"/><path class=\"s\" d=\"M10.6 12.6h4.4v2.2a1.1 1.1 0 0 1-1.1 1.1h-2.2a1.1 1.1 0 0 1-1.1-1.1zM17 12.6h4.4v2.2a1.1 1.1 0 0 1-1.1 1.1h-2.2a1.1 1.1 0 0 1-1.1-1.1z\"/><path d=\"M15 13.2h2M14.6 17.6c1 .5 2.2.4 3.1-.5\"/><path class=\"a\" d=\"M4.5 30c0-5 3.5-8 7.5-9.2l4 4.2 4-4.2c4 1.2 7.5 4.2 7.5 9.2z\"/><path d=\"M12 20.8l-2 4.7 4-.6M20 20.8l2 4.7-4-.6M16 25v5\"/>"],
    "deja-vu": ["The Matrix", "<g class=\"a\" transform=\"translate(10 0)\" stroke-dasharray=\"1.8 1.6\" opacity=\".75\"><circle cx=\"10\" cy=\"11\" r=\"4\"/><path d=\"M6.4 9.6L6.6 4.5l3.2 2.8zM13.6 9.6l-.2-5.1-3.2 2.8z\"/><path d=\"M6.8 14.2C4.8 17.5 4.4 23 5.5 28h9c1.1-5 .7-10.5-1.3-13.8z\"/></g><path d=\"M14.5 27c3 0 5-1.6 4.6-5\" transform=\"translate(10 0)\" stroke-dasharray=\"1.8 1.6\" opacity=\".75\"/><g class=\"s\"><circle cx=\"10\" cy=\"11\" r=\"4\"/><path d=\"M6.4 9.6L6.6 4.5l3.2 2.8zM13.6 9.6l-.2-5.1-3.2 2.8z\"/><path d=\"M6.8 14.2C4.8 17.5 4.4 23 5.5 28h9c1.1-5 .7-10.5-1.3-13.8z\"/></g><path d=\"M14.5 27c3 0 5-1.6 4.6-5\"/><path d=\"M2 3.5h4M24 3h5M27 6.5h3\"/>"],
    "combo-breaker": ["Killer Instinct", "<rect class=\"a\" x=\"1.8\" y=\"12.5\" width=\"11\" height=\"7\" rx=\"3.5\" transform=\"rotate(-30 7.3 16)\"/><rect class=\"a\" x=\"19.2\" y=\"12.5\" width=\"11\" height=\"7\" rx=\"3.5\" transform=\"rotate(-30 24.7 16)\"/><path d=\"M11 13.2c1.2-1.8 3.2-2.2 4.6-1.4M21 18.8c-1.2 1.8-3.2 2.2-4.6 1.4\"/><path d=\"M16 3.5v4M22.5 6l-2 3M9.5 26l2-3M16 28.5v-4M5 6.5l2.5 2M27 25.5l-2.5-2\"/>"],
    "press-f": ["Call of Duty: Advanced Warfare", "<rect class=\"a\" x=\"6\" y=\"5\" width=\"20\" height=\"20\" rx=\"4\"/><path d=\"M6 21h20\"/><text x=\"16\" y=\"18\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"12\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">F</text><path d=\"M10 29h12\"/>"],
    "precious": ["The Lord of the Rings", "<ellipse class=\"a\" cx=\"16\" cy=\"18\" rx=\"10\" ry=\"9\"/><ellipse cx=\"16\" cy=\"18\" rx=\"6\" ry=\"5.2\"/><path d=\"M9 12c2-2 4.5-3 7-3\" stroke-dasharray=\"1 2\"/><path d=\"M24 4l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8z\"/>"],
    "fellowship": ["The Lord of the Rings", "<path class=\"a\" d=\"M16 3c5 3 8 8 8 13s-3 10-8 13c-5-3-8-8-8-13s3-10 8-13z\"/><path d=\"M16 7v18M11 12l5 4 5-4M11 19l5 4 5-4\"/>"],
    "high-noon": ["Overwatch", "<circle class=\"a\" cx=\"16\" cy=\"16\" r=\"11\"/><path d=\"M16 16V7.5M16 16l.01.01\"/><path d=\"M16 3v2M29 16h-2M16 29v-2M3 16h2\"/><path class=\"s\" d=\"M14.6 6h2.8l-1.4 3z\"/>"],
    "great-success": ["Borat", "<path class=\"a\" d=\"M6.5 31c.2-5 2.8-7.3 6.4-8.5l3.1 2.7 3.1-2.7c3.6 1.2 6.2 3.5 6.4 8.5\"/><path class=\"s\" d=\"M15 25.6h2l.9 5.4h-3.8z\"/><path d=\"M10.7 9.5v5c0 4.5 2.3 7.3 5.3 7.3s5.3-2.8 5.3-7.3v-5\"/><path class=\"s\" d=\"M10 13.3C7.8 12.8 7 10.7 8.2 9.2 7 7.3 8.2 5.2 10.1 5.1 10.4 3 12.7 1.9 14.3 2.8 15.7 1.3 18.1 1.4 19.1 2.9 21.2 2.4 23 4 22.6 5.9 24.5 6.8 24.8 9 23.5 10.2 24.1 11.7 23.3 13 22 13.3L21.3 9.3C19.7 8.4 18.3 9 16.8 8.2 14.9 9.2 12.3 8.3 10.7 9.3Z\"/><path d=\"M12.3 11.6l2.3-.3M19.7 11.6l-2.3-.3\" stroke-width=\"1.5\"/><path d=\"M13.6 13.3v.1M18.4 13.3v.1\" stroke-width=\"1.5\"/><path d=\"M16 12.8v2.3\" stroke-width=\"1.2\"/><path class=\"s\" d=\"M16 15.9c-1.3-1-4.1-.8-4.7 2.2 1.7.7 3.5.5 4.7-.5 1.2 1 3 1.2 4.7.5-.6-3-3.4-3.2-4.7-2.2z\"/><path d=\"M14.2 19.6c1.1.6 2.5.6 3.6 0\" stroke-width=\"1.2\"/><path class=\"a\" d=\"M2.3 20.8h4.5a1.2 1.2 0 0 1 1.2 1.2v2.8a1.4 1.4 0 0 1-1.4 1.4H2.3a.9.9 0 0 1-.9-.9v-3.6a.9.9 0 0 1 .9-.9zM3.2 20.8l.7-3.7c.3-1.3 2.2-1 2.1.3l-.2 3.4M5.3 23.5H8\" stroke-width=\"1.3\"/><path class=\"a\" d=\"M2.3 20.8h4.5a1.2 1.2 0 0 1 1.2 1.2v2.8a1.4 1.4 0 0 1-1.4 1.4H2.3a.9.9 0 0 1-.9-.9v-3.6a.9.9 0 0 1 .9-.9zM3.2 20.8l.7-3.7c.3-1.3 2.2-1 2.1.3l-.2 3.4M5.3 23.5H8\" stroke-width=\"1.3\" transform=\"translate(32) scale(-1 1)\"/>"],
    "great-sportsmanship": ["Rocket League", "<path class=\"s\" d=\"M1.5 11.5l4.5-1.5 3.5 10.5-4.5 1.5zM30.5 11.5L26 10l-3.5 10.5 4.5 1.5z\"/><path class=\"a\" d=\"M8.6 12.2l5-2.4c1.5-.7 3.1-.6 4.4.2l5.2 3.2 1.5 6.2-3 2.4-6.6 3.2c-1 .5-2.1 0-2.4-1L8.9 20z\"/><path d=\"M17 10l-4.2 4a1.6 1.6 0 0 0 2.2 2.3l3-2.4 4.4 4M14.5 19.5l3 2.4M12.4 21.8l2 1.6\"/>"],
    "not-entertained": ["Gladiator", "<path class=\"a\" d=\"M3 11.5v13c0 2.5 5.8 4.5 13 4.5s13-2 13-4.5v-13c0 2.5-5.8 4.5-13 4.5S3 14 3 11.5z\"/><path d=\"M3 11.5C3 9 8.8 7 16 7s13 2 13 4.5M3 18.5c0 2.5 5.8 4.5 13 4.5s13-2 13-4.5\"/><path d=\"M7.5 14.8v4.4M12 15.7v4.6M16 16v4.6M20 15.7v4.6M24.5 14.8v4.4M7.5 21.8v4.4M12 22.7v4.8M16 23v5M20 22.7v4.8M24.5 21.8v4.4\"/><path d=\"M22 7.4l1.5-3 1.6 1.4 1.2-1.8.7 4\"/>"],
    "this-is-the-way": ["The Mandalorian", "<path class=\"a\" d=\"M7 15C7 8.5 11 4 16 4s9 4.5 9 11v8.5c0 1.8-1 2.8-2.5 3.3L20 28.5h-8l-2.5-1.7C8 26.3 7 25.3 7 23.5z\"/><path class=\"s\" d=\"M9.5 12.5h13v3.2H18v8.6h-4v-8.6H9.5z\"/><path d=\"M9 20.5l2.5 1.6M23 20.5l-2.5 1.6M7 10.5L4.5 9.5V18\"/>"],
    "float-down-here": ["It", "<ellipse class=\"a\" cx=\"16\" cy=\"11\" rx=\"7\" ry=\"8\"/><path d=\"M16 19l-1.2 2h2.4z\"/><path d=\"M16 21c-1.5 2.5 1.5 4-.5 8\"/><path d=\"M12.5 8a4 4 0 0 1 3-2.5\"/>"],
    "those-who-come-after": ["Clair Obscur: Expedition 33", "<path d=\"M3 29h26\"/><path class=\"a\" d=\"M12 29V8l4-5 4 5v21z\"/><text x=\"16\" y=\"19.5\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"7.5\" font-weight=\"900\" fill=\"currentColor\" stroke=\"none\">33</text><path d=\"M6 29v-9l4 1.6L6 23.2\"/><path class=\"s\" d=\"M23 25.5c.8-1.3 2.2-1.3 3 0-.8 1.3-2.2 1.3-3 0zM25 22.5c.6-1 1.6-1 2.2 0-.6 1-1.6 1-2.2 0z\"/>"],
    "shift-tab": ["Steam", "<rect class=\"a\" x=\"3\" y=\"5\" width=\"26\" height=\"18\" rx=\"2.5\"/><path d=\"M11 28h10M16 23v5\"/><rect class=\"s\" x=\"6\" y=\"9\" width=\"9\" height=\"11\" rx=\"1.5\"/><path d=\"M18 10h7M18 13.5h7M18 17h4\"/>"],
    "absolute-cinema": ["Absolute Cinema", "<g fill=\"currentColor\" stroke=\"none\" font-family=\"Geom, system-ui, sans-serif\" text-anchor=\"middle\"><text x=\"16\" y=\"7.2\" font-size=\"5\" font-weight=\"700\" letter-spacing=\".4\">ABSOLUTE</text><text x=\"16\" y=\"14.6\" font-size=\"7.6\" font-weight=\"900\" letter-spacing=\".2\">CINEMA</text></g><g class=\"a\" stroke-width=\"2\"><path transform=\"translate(-.6 8.4) scale(.74)\" d=\"M4.5 30v-3.5L2.2 21.4a1.3 1.3 0 0 1 2.3-1.1l1.7 2.8V15.5a1.2 1.2 0 0 1 2.4 0V21v-7a1.2 1.2 0 0 1 2.4 0v7-6a1.2 1.2 0 0 1 2.4 0v6.5-4.5a1.2 1.2 0 0 1 2.4 0v7c0 3-1.2 5.3-3 7z\"/><path transform=\"translate(32.6 8.4) scale(-.74 .74)\" d=\"M4.5 30v-3.5L2.2 21.4a1.3 1.3 0 0 1 2.3-1.1l1.7 2.8V15.5a1.2 1.2 0 0 1 2.4 0V21v-7a1.2 1.2 0 0 1 2.4 0v7-6a1.2 1.2 0 0 1 2.4 0v6.5-4.5a1.2 1.2 0 0 1 2.4 0v7c0 3-1.2 5.3-3 7z\"/></g>"],
    "the-purge": ["The Purge", "<path class=\"a\" d=\"M16 3c6 0 9.5 4.5 9.5 11S21.5 29 16 29 6.5 21 6.5 14 10 3 16 3z\"/><path d=\"M10.5 12.5l3 1.2M21.5 12.5l-3 1.2\"/><circle class=\"s\" cx=\"12\" cy=\"15\" r=\"1.2\"/><circle class=\"s\" cx=\"20\" cy=\"15\" r=\"1.2\"/><path d=\"M11 21c3 2.2 7 2.2 10 0\"/><path d=\"M12 20.6v1.6M14.5 21.6v1.8M17.5 21.6v1.8M20 20.6v1.6\"/><path d=\"M16 7v2\"/>"],
    "home-alone": ["Home Alone", "<path d=\"M21 9V4.5h3.5v7.5\"/><path class=\"a\" d=\"M6 13.5L16 5l10 8.5V28H6z\"/><path d=\"M3 16L16 4.5 29 16\"/><path d=\"M3 28h26\"/><path d=\"M13 28v-7a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v7\"/><circle cx=\"16\" cy=\"23.3\" r=\"1.4\"/><rect class=\"s\" x=\"8\" y=\"15\" width=\"3.5\" height=\"3.5\" rx=\".5\"/><rect x=\"20.5\" y=\"15\" width=\"3.5\" height=\"3.5\" rx=\".5\"/>"],
    "carl": ["Deep Rock Galactic", "<path class=\"a\" d=\"M7 15a9 9 0 0 1 18 0z\"/><path d=\"M5 15h22\"/><circle cx=\"16\" cy=\"9\" r=\"2\"/><path d=\"M14 6.5l-2-2M18 6.5l2-2M16 6V4\"/><path d=\"M8 15c0 8 3.5 13 8 13s8-5 8-13\"/><path d=\"M11.5 18h.01M20.5 18h.01\"/><path d=\"M12 21c2.5 1.5 5.5 1.5 8 0\"/><path d=\"M14 24v3M18 24v3\"/>"],
    "lost": ["Lost", "<path d=\"M11 28c0-8 1-14 3.5-18\"/><path class=\"a\" d=\"M14.5 10c-3-3-8-3-11-.5 3 0 6 .5 8 2.5M14.5 10c1-4 5.5-6 9-5-2.5 1-4.5 2.5-5.5 4.5M14.5 10c4-1 8.5 1 10 4.5-3-1.5-6-1.5-8.5-.5M14.5 10c-2 3-2.5 7-1.5 10\"/><path d=\"M2 28c4-3 24-3 28 0\"/><circle cx=\"25\" cy=\"23\" r=\"1\"/>"],
    "gta": ["Grand Theft Auto: San Andreas", "<circle cx=\"8\" cy=\"22\" r=\"5\"/><circle cx=\"24\" cy=\"22\" r=\"5\"/><path d=\"M8 22l5-9h8M13 13l3 9H8M21 13l3 9M21 13l-1.5-4H17M16 22l5-9\"/><path class=\"a\" d=\"M11 9.5h4l-.5 2h-3z\"/><path d=\"M13 9.5v3.5\"/>"],
    "say-my-name": ["Breaking Bad", "<path class=\"a\" d=\"M9 17v-6c0-2.5 2.5-4.5 7-4.5s7 2 7 4.5v6z\"/><path d=\"M9 14h14\"/><path d=\"M3 18.5c5-2 21-2 26 0-5 2-21 2-26 0z\"/><path class=\"a\" d=\"M6 28l2-4.5 2.5 1-1 3.5zM20 28l1.5-5 3 .5 1 4.5z\"/><path d=\"M13 28h3\"/>"],
    "thats-what-she-said": ["The Office", "<path class=\"a\" d=\"M6 11h15v13a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z\"/><path d=\"M21 14h2a3.5 3.5 0 0 1 0 7h-2\"/><path d=\"M9 16h9M9 19h6M9 22h7\"/><path d=\"M10 8c0-1.5 1.5-1.5 1.5-3M15 8c0-1.5 1.5-1.5 1.5-3\"/>"],
    "north-remembers": ["Game of Thrones", "<path class=\"a\" d=\"M5 4l6 8h10l6-8 1 12-4.5 7L16 29l-7.5-6L4 16z\"/><path d=\"M11 12l-2 3M21 12l2 3\"/><path d=\"M11.5 16l2.5 1M20.5 16l-2.5 1\"/><path d=\"M13.5 23h5l-2.5 2.5z\"/><path d=\"M16 17v6\"/>"],
    "patrick-jane": ["The Mentalist", "<path class=\"a\" d=\"M7 12h16v4a8 8 0 0 1-16 0z\"/><path d=\"M23 13.5h1.5a3 3 0 0 1 0 6H22\"/><ellipse cx=\"15\" cy=\"26\" rx=\"11\" ry=\"2\"/><path d=\"M12 9c0-2 2-2 2-4M17 9c0-2 2-2 2-4\"/>"],
    "saving-people": ["Supernatural", "<circle cx=\"16\" cy=\"16\" r=\"9.5\"/><path class=\"a\" d=\"M16 7.5l5 15.4L7.9 13.4h16.2L11 22.9z\"/><path d=\"M16 2v2.5M16 27.5V30M2 16h2.5M27.5 16H30M6 6l1.8 1.8M24.2 24.2L26 26M26 6l-1.8 1.8M7.8 24.2L6 26\"/>"],
    "dark-passenger": ["Dexter", "<path class=\"a\" d=\"M10.5 21.5L25 5c1.5 5-1.5 11-11.5 19.5z\"/><path d=\"M4 28l6.5-6.5M7.5 23l3 3\"/><path class=\"s\" d=\"M24 20c1.2 1.6 1.8 2.6 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-.8.6-1.8 1.8-3.4zM19 25c1 1.3 1.5 2.1 1.5 2.8a1.5 1.5 0 0 1-3 0c0-.7.5-1.5 1.5-2.8zM27.5 26c.8 1 1.2 1.7 1.2 2.2a1.2 1.2 0 0 1-2.4 0c0-.5.4-1.2 1.2-2.2z\"/>"],
    "surprise": ["Dexter", "<path d=\"M4 10l9 3.5M28 10l-9 3.5\"/><ellipse class=\"a\" cx=\"10\" cy=\"17\" rx=\"4\" ry=\"2.5\"/><ellipse class=\"a\" cx=\"22\" cy=\"17\" rx=\"4\" ry=\"2.5\"/><circle class=\"s\" cx=\"11\" cy=\"17\" r=\"1.3\"/><circle class=\"s\" cx=\"21\" cy=\"17\" r=\"1.3\"/><path d=\"M11 25c3-1.5 7-1.5 10 0\"/>"],
    "bay-harbor": ["Dexter", "<path class=\"a\" d=\"M3 19h26l-4 5.5H7.5z\"/><path d=\"M10 19v-4.5h9l3 4.5M13 14.5V8l7 5\"/><path d=\"M2 28c2.5-1.5 4.5 1.5 7 0s4.5 1.5 7 0 4.5 1.5 7 0 4.5 1.5 7 0\"/><circle cx=\"25\" cy=\"7\" r=\"2.5\"/>"],
    "one-who-knocks": ["Breaking Bad", "<path class=\"a\" d=\"M8 28V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v23z\"/><path d=\"M5 28h20M11 8h8v6h-8zM11 17h8v6h-8z\"/><circle class=\"s\" cx=\"19.5\" cy=\"15.5\" r=\".9\"/><path d=\"M25 12c1 1.2 1 3.8 0 5M27.5 10c2 2.5 2 6.5 0 9\"/>"],
    "better-call-saul": ["Better Call Saul", "<path class=\"a\" d=\"M8 4l4.5 1 1.2 5.5-3 2.3a15 15 0 0 0 8.5 8.5l2.3-3 5.5 1.2 1 4.5c0 2-2 3.5-4 3.5C13 27.5 4.5 19 4.5 8c0-2 1.5-4 3.5-4z\"/><path d=\"M19 4.5a8.5 8.5 0 0 1 8.5 8.5M19 9a4 4 0 0 1 4 4\"/>"],
    "blake": ["The Mentalist", "<path class=\"a\" d=\"M10 29v-9l-3.5-4.5a1.6 1.6 0 0 1 2.6-2L11 15.5V6.5a1.5 1.5 0 0 1 3 0V14V5a1.5 1.5 0 0 1 3 0v9V6.5a1.5 1.5 0 0 1 3 0V15V9a1.5 1.5 0 0 1 3 0v11c0 5-3 9-7 9z\"/><circle class=\"s\" cx=\"14\" cy=\"21\" r=\"1.1\"/><circle class=\"s\" cx=\"18\" cy=\"21\" r=\"1.1\"/><circle class=\"s\" cx=\"16\" cy=\"24.2\" r=\"1.1\"/>"],
    "devils-hour": ["Lucifer", "<path class=\"a\" d=\"M9 9C6.5 7 6 4 6.5 2.5c1.8 1.5 4 2.7 5.5 3.5M23 9c2.5-2 3-5 2.5-6.5-1.8 1.5-4 2.7-5.5 3.5\"/><text x=\"16\" y=\"22.5\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"13\" font-weight=\"800\" letter-spacing=\"-.6\" fill=\"currentColor\" stroke=\"none\">666</text><path d=\"M5 27c4 1.5 18 1.5 22 0\"/><path class=\"s\" d=\"M27 27l2.5-2-.4 3z\"/>"],
    "mayhem-vote": ["Sons of Anarchy", "<path class=\"a\" d=\"M13 4.5l7 7-3.5 3.5-7-7z\"/><path d=\"M11.5 6l7 7M15 9.5L4 20.5\"/><path d=\"M14 27h14M16 27v-3h10v3\"/><path d=\"M4 20.5l-1.5 1.5\"/>"],
    "samcro": ["Sons of Anarchy", "<circle cx=\"7\" cy=\"21.5\" r=\"4.5\"/><circle cx=\"25\" cy=\"21.5\" r=\"4.5\"/><path d=\"M7 21.5l5-7h7.5l5.5 7M12 14.5l3 7h5l-.5-7M19.5 14.5l2-4.5h3M9 12.5h5.5\"/><path class=\"a\" d=\"M13.2 14.5c1-2.3 5.3-2.3 6.3 0z\"/><rect class=\"a\" x=\"13\" y=\"16\" width=\"6\" height=\"5\" rx=\"1\"/><path d=\"M19.5 18.5h4.5\"/><circle class=\"s\" cx=\"7\" cy=\"21.5\" r=\"1\"/><circle class=\"s\" cx=\"25\" cy=\"21.5\" r=\"1\"/>"],
    "business-card": ["American Psycho", "<rect class=\"a\" x=\"3\" y=\"8\" width=\"26\" height=\"16\" rx=\"1.5\"/><path d=\"M8 13h16M11 16.5h10M9 20h5M18 20h5\"/><path d=\"M5.5 10.5h.01M26.5 21.5h.01\"/>"],
    "videotapes": ["American Psycho", "<rect class=\"a\" x=\"2.5\" y=\"7\" width=\"27\" height=\"18\" rx=\"2\"/><rect x=\"7\" y=\"10\" width=\"18\" height=\"8\" rx=\"4\"/><circle cx=\"11\" cy=\"14\" r=\"2\"/><circle cx=\"21\" cy=\"14\" r=\"2\"/><path d=\"M7 25l2-4h14l2 4\"/>"],
    "paul-allen": ["American Psycho", "<rect x=\"2.5\" y=\"5\" width=\"22\" height=\"13.5\" rx=\"1.5\"/><rect class=\"a\" x=\"7.5\" y=\"12\" width=\"22\" height=\"13.5\" rx=\"1.5\"/><path d=\"M12 17h13M14 20.5h9\"/><path d=\"M27 5l.6 1.6 1.6.6-1.6.6L27 9.4l-.6-1.6-1.6-.6 1.6-.6z\"/>"],
    "ithaca": ["The Odyssey", "<path class=\"a\" d=\"M3 20h26c-1 3-3 5-6 5H9c-3 0-5-2-6-5z\"/><path d=\"M3 20c-1-2-1-4 0-5M29 20c1-2 1-4 0-6\"/><path d=\"M16 20V3\"/><path class=\"a\" d=\"M16 5h-8.5c0 4 .5 8 1 11H16z\"/><path d=\"M9 9h7M8.8 12.5H16\"/><path d=\"M8 25l-2 4M13 25l-1 4M19 25l1 4M24 25l2 4\"/>"],
    "amaze": ["Project Hail Mary", "<path class=\"a\" d=\"M16 3c4 4 5.5 10 5 17H11c-.5-7 1-13 5-17z\"/><circle cx=\"16\" cy=\"11\" r=\"2.2\"/><path d=\"M11.3 15.5L7 21v3.5l4-2.5M20.7 15.5L25 21v3.5l-4-2.5\"/><path class=\"s\" d=\"M13.5 21l2.5 7 2.5-7z\"/><path d=\"M5 6h.01M8 11h.01M4 15h.01M27.5 13h.01\"/><path d=\"M25 3v4.5M25 3l3.5.8v4.4\"/><circle class=\"s\" cx=\"24.2\" cy=\"7.8\" r=\"1\"/><circle class=\"s\" cx=\"27.7\" cy=\"8.4\" r=\"1\"/>"],
    "fist-my-bump": ["Project Hail Mary", "<path class=\"a\" d=\"M2 12h8a4 4 0 0 1 4 4v1a4 4 0 0 1-4 4H2z\"/><path d=\"M10 12v9M7 12v9M10 16.5h4\"/><path class=\"a\" d=\"M30 12h-8a4 4 0 0 0-4 4v1a4 4 0 0 0 4 4h8z\"/><path d=\"M22 12v9M25 12v9M22 16.5h-4\"/><path d=\"M16 4v4M10.5 6l2 3M21.5 6l-2 3M16 25v3\"/>"],
    "frank-castle": ["The Punisher", "<rect class=\"a\" x=\"4\" y=\"9\" width=\"24\" height=\"5\" rx=\"1\"/><path d=\"M7.5 10.5v2M9.5 10.5v2M11.5 10.5v2M26.5 9V7.5\"/><path class=\"a\" d=\"M5.5 14h14v2.5H11.5L10 27H4.5L6 16.5z\"/><path d=\"M12 16.5c0 3 1.5 4 4.5 4v-4M14.3 16.5v2.2\"/><path d=\"M5.8 20h4.6M5.3 23.3h4.6\" stroke-width=\"1\"/>"],
    "patient-zero": ["Pluribus", "<circle class=\"a\" cx=\"16\" cy=\"16\" r=\"7\"/><path d=\"M16 9V4.5M16 23v4.5M9 16H4.5M23 16h4.5M11 11L7.8 7.8M21 21l3.2 3.2M21 11l3.2-3.2M11 21l-3.2 3.2\"/><circle cx=\"16\" cy=\"4\" r=\"1.3\"/><circle cx=\"16\" cy=\"28\" r=\"1.3\"/><circle cx=\"4\" cy=\"16\" r=\"1.3\"/><circle cx=\"28\" cy=\"16\" r=\"1.3\"/><circle cx=\"7.3\" cy=\"7.3\" r=\"1.3\"/><circle cx=\"24.7\" cy=\"24.7\" r=\"1.3\"/><circle cx=\"24.7\" cy=\"7.3\" r=\"1.3\"/><circle cx=\"7.3\" cy=\"24.7\" r=\"1.3\"/><circle class=\"s\" cx=\"14\" cy=\"14.5\" r=\"1\"/><circle class=\"s\" cx=\"18\" cy=\"18\" r=\"1.3\"/>"],
    "flowers": ["The Walking Dead", "<circle class=\"s\" cx=\"10\" cy=\"9\" r=\"2\"/><path class=\"a\" d=\"M10 4a2.5 2.5 0 0 1 2.5 2.5A2.5 2.5 0 0 1 15 9a2.5 2.5 0 0 1-2.5 2.5A2.5 2.5 0 0 1 10 14a2.5 2.5 0 0 1-2.5-2.5A2.5 2.5 0 0 1 5 9a2.5 2.5 0 0 1 2.5-2.5A2.5 2.5 0 0 1 10 4z\"/><circle class=\"s\" cx=\"22\" cy=\"13\" r=\"1.7\"/><path class=\"a\" d=\"M22 9a2 2 0 0 1 2 2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2 2 2 0 0 1-2-2 2 2 0 0 1 2-2 2 2 0 0 1 2-2z\"/><path d=\"M10 14v14M22 17v11M10 22c-2-2-4-2-6-1.5M22 23c1.5-1.5 3.5-1.5 5-1M4 28h24\"/>"],
    "coral": ["The Walking Dead", "<path class=\"a\" d=\"M10 17c0-6 1.5-11 6-11s6 5 6 11z\"/><path d=\"M13 7c1.5 1.5 4.5 1.5 6 0\"/><path d=\"M2.5 17c3 4 24 4 27 0-2-1-4-1-7.5 0-4 1-10 1-12 0-3.5-1-5.5-1-7.5 0z\"/><path class=\"s\" d=\"M16 10.5l.8 1.7 1.8.2-1.4 1.2.4 1.8-1.6-.9-1.6.9.4-1.8-1.4-1.2 1.8-.2z\"/>"],
    "eeny-meeny": ["The Walking Dead", "<g transform=\"rotate(-45 16 16)\"><circle cx=\"2.8\" cy=\"16\" r=\"1.8\"/><path class=\"a\" d=\"M4.6 15.1L12 14.6C16 13.6 22 12.6 26.3 12.6a3.4 3.4 0 0 1 0 6.8c-4.3 0-10.3-1-14.3-2l-7.4-.5z\"/><path d=\"M14 12.4l1.6 7.4 1.6-7.6 1.6 7.8 1.6-8 1.6 8.1 1.6-8.2 1.6 8.2 1.6-8.2\" stroke-width=\"1.1\"/><path d=\"M15.2 10.8l.8 1.8M18.4 10.4l.8 1.9M21.6 10.3l.8 1.9M17 21.3l.8-1.8M20.2 21.6l.8-1.9M23.4 21.7l.8-1.9\" stroke-width=\"1\"/></g>"],
    "rock-and-stone": ["Deep Rock Galactic", "<path d=\"M5 28L22 9M27 28L10 9\"/><path class=\"a\" d=\"M17 3.5c5-1 9 1.5 11.5 6.5l-2 1.5c-2.5-3.5-5.5-5-9-5z\"/><path class=\"a\" d=\"M15 3.5c-5-1-9 1.5-11.5 6.5l2 1.5c2.5-3.5 5.5-5 9-5z\"/><path d=\"M3.5 26.5l3 2.5M28.5 26.5l-3 2.5\"/>"],
    "place-of-power": ["The Witcher 3", "<path class=\"a\" d=\"M10 29V10l6-6 6 6v19z\"/><path d=\"M16 9v6M13 12l3 3 3-3M14 19l2 2 2-2M16 21v3\"/><path d=\"M4 29h24\"/><path d=\"M5 12l2 1M27 12l-2 1M4 19h2.5M28 19h-2.5M6 25l2-1M26 25l-2-1\"/>"],
    "samurai": ["Cyberpunk 2077", "<rect x=\"3\" y=\"16\" width=\"6\" height=\"12\"/><rect class=\"a\" x=\"10\" y=\"9\" width=\"6.5\" height=\"19\"/><rect x=\"17.5\" y=\"13\" width=\"5\" height=\"15\"/><rect x=\"23.5\" y=\"18\" width=\"5.5\" height=\"10\"/><path d=\"M5 19h2M5 22.5h2M12.5 13h1.5M12.5 17h1.5M12.5 21h1.5M19.5 16.5h1M19.5 20h1M25.5 21.5h1.5M2 28h28\"/><path class=\"a\" d=\"M13.2 8.5c-2.2-1.8-1.6-4.2-.2-6 .3 1.4 1.2 2 1.8 1 1.6 1.5 1.6 3.6-.4 5z\"/><path d=\"M22 4l.8 1.6M27 6.5l-1.2 1.2M19 2.5v1.5\" stroke-width=\"1.2\"/>"],
    "coin": ["The Witcher 3", "<ellipse cx=\"13\" cy=\"25\" rx=\"9\" ry=\"3\"/><path d=\"M4 21v4M22 21v4\"/><ellipse cx=\"13\" cy=\"21\" rx=\"9\" ry=\"3\"/><path d=\"M4 17v4M22 17v4\"/><ellipse class=\"a\" cx=\"13\" cy=\"17\" rx=\"9\" ry=\"3\"/><circle class=\"a\" cx=\"23\" cy=\"9\" r=\"6\"/><path d=\"M20 6.5l1.5 2.5h3L26 6.5 25 11l-2 1.5L21 11z\"/>"],
    "friend-of-a-friend": ["Cheevio", "<circle cx=\"5.5\" cy=\"15\" r=\"2.5\"/><path d=\"M1.5 23.5a4 4 0 0 1 8 0\"/><circle class=\"a\" cx=\"16\" cy=\"13.5\" r=\"3\"/><path class=\"a\" d=\"M11 23.5a5 5 0 0 1 10 0z\"/><circle cx=\"26.5\" cy=\"15\" r=\"2.5\"/><path d=\"M22.5 23.5a4 4 0 0 1 8 0\"/><path class=\"s\" d=\"M23.8 11.3l-.5-3.6 1.6 1.3 1.6-2.2 1.6 2.2 1.6-1.3-.5 3.6z\"/><path d=\"M8.8 18h3.4M19.8 18h3.4\" stroke-dasharray=\"1.2 1.6\"/><path d=\"M2 27h28\"/>"],
    "mentalist": ["The Mentalist", "<circle class=\"a\" cx=\"16\" cy=\"14\" r=\"10\"/><path class=\"s\" d=\"M11.5 10.5c0-1 .7-1.8 1.5-1.8s1.5.8 1.5 1.8-.7 2.3-1.5 2.3-1.5-1.3-1.5-2.3zM17.5 10.5c0-1 .7-1.8 1.5-1.8s1.5.8 1.5 1.8-.7 2.3-1.5 2.3-1.5-1.3-1.5-2.3z\"/><path d=\"M10 16c2.5 4 9.5 4 12 0\"/><path d=\"M11 22v3.5M15 24v5M20 23v3\"/><circle class=\"s\" cx=\"11\" cy=\"26.5\" r=\"1\"/><circle class=\"s\" cx=\"15\" cy=\"30\" r=\"1\"/><circle class=\"s\" cx=\"20\" cy=\"27\" r=\"1\"/>"],
    "psychosis": ["The Outlast Trials", "<path class=\"a\" d=\"M6 13.5c2.8-5 7-7.5 11.5-7.5s8.7 2.5 11.5 7.5c-2.8 5-7 7.5-11.5 7.5S8.8 18.5 6 13.5z\" stroke-dasharray=\"1.6 1.8\" opacity=\".75\"/><circle cx=\"17.5\" cy=\"13.5\" r=\"3.6\" stroke-dasharray=\"1.4 1.6\" opacity=\".75\"/><path d=\"M3 17c2.8-5 7-7.5 11.5-7.5S23.2 12 26 17c-2.8 5-7 7.5-11.5 7.5S5.8 22 3 17z\"/><circle class=\"a\" cx=\"14.5\" cy=\"17\" r=\"4\"/><circle class=\"s\" cx=\"14.5\" cy=\"17\" r=\"1.7\"/><path d=\"M10.5 23.8v3.4M14.5 24.5v5M18.5 23.8v2.4\"/>"],
    "prime-asset": ["The Outlast Trials", "<rect class=\"s\" x=\"9\" y=\"2.5\" width=\"14\" height=\"3.5\" rx=\"1\"/><path class=\"a\" d=\"M10 6h12v2.2c2.5 1 4 3.1 4 5.6V25a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V13.8c0-2.5 1.5-4.6 4-5.6z\"/><path d=\"M11.4 19.3c-1.5-.3-2.5-1.6-2.3-3 .2-1.3 1.3-2.2 2.5-2.2.4-1.5 1.8-2.4 3.3-2.1.9-.9 2.4-1 3.5-.2 1.4-.4 2.9.4 3.3 1.8 1.4.3 2.3 1.6 2 3-.2 1.2-1.2 2.1-2.4 2.2-.3 1.4-1.6 2.3-3 2.1-1 .9-2.6 1-3.7.2-1.4.3-2.9-.5-3.2-1.8z\"/><path d=\"M16 12.3v8.6M12.3 16.3c1 .6 2.1.6 3.1 0M17.2 15.6c1 .7 2.3.6 3.2-.2\" stroke-width=\"1.2\"/><path d=\"M6.5 23.5c3 1 6-1 9.5 0s6.5 1 9.5 0\" stroke-width=\"1.2\"/><circle cx=\"10.5\" cy=\"26\" r=\".8\"/><circle cx=\"21.5\" cy=\"25.8\" r=\".6\"/><circle cx=\"19\" cy=\"9.8\" r=\".6\"/>"],
    "five-nights": ["Five Nights at Freddy's", "<rect class=\"a\" x=\"3\" y=\"5\" width=\"26\" height=\"17\" rx=\"2.5\"/><path d=\"M11 28h10M16 22v6\"/><text x=\"16\" y=\"17.2\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"8\" font-weight=\"800\" fill=\"currentColor\" stroke=\"none\">6 AM</text><circle class=\"s\" cx=\"25.5\" cy=\"8.5\" r=\"1.1\"/>"],
    "aura-farming": ["Aura Farming", "<circle class=\"a\" cx=\"16\" cy=\"10.5\" r=\"7.5\" stroke=\"none\"/><circle class=\"s\" cx=\"16\" cy=\"6.5\" r=\"1.9\"/><path d=\"M16 9v6M10.5 11.5L16 11l5.5-3.5M16 15l-2.5 5M16 15l2.5 5\"/><path class=\"a\" d=\"M2 20h28c-1.6 3.4-5 5.5-9 5.5H11c-4 0-7.4-2.1-9-5.5z\"/><path d=\"M4 29.5c2-1 4 1 6 0s4 1 6 0 4 1 6 0 4 1 6 0\"/><path d=\"M5 4.5l1.2 2M27 4.5l-1.2 2M3 10h2.2M29 10h-2.2\"/>"],
    "not-quite-my-tempo": ["Whiplash", "<path class=\"a\" d=\"M5 15a11 3.6 0 0 0 22 0v8.5a11 3.6 0 0 1-22 0z\"/><ellipse cx=\"16\" cy=\"15\" rx=\"11\" ry=\"3.6\"/><path d=\"M8 18.3v8M13 18.9v8.6M19 18.9v8.6M24 18.3v8\"/><path d=\"M4.5 4.5l10 8.8M27.5 4.5l-10 8.8\"/><circle class=\"s\" cx=\"4.2\" cy=\"4.2\" r=\"1.3\"/><circle class=\"s\" cx=\"27.8\" cy=\"4.2\" r=\"1.3\"/><circle class=\"s\" cx=\"19.5\" cy=\"15.6\" r=\"1.1\"/><circle class=\"s\" cx=\"12.3\" cy=\"14.4\" r=\".8\"/><circle class=\"s\" cx=\"22.5\" cy=\"14.2\" r=\".6\"/><path class=\"s\" d=\"M26.2 19.5c.9 1.3 1.4 2.2 1.4 2.9a1.4 1.4 0 0 1-2.8 0c0-.7.5-1.6 1.4-2.9z\"/>"],
    "for-the-plot": ["For the Plot", "<path class=\"a\" d=\"M5 6.5C8.5 5 12.5 5 16 7c3.5-2 7.5-2 11-.5v19c-3.5-1.5-7.5-1.5-11 .5-3.5-2-7.5-2-11-.5z\"/><path d=\"M16 7v19.5\"/><circle class=\"s\" cx=\"24.5\" cy=\"24.5\" r=\"6\"/><text x=\"24.5\" y=\"26.6\" text-anchor=\"middle\" font-family=\"Geom, system-ui, sans-serif\" font-size=\"5.6\" font-weight=\"800\" fill=\"#160910\" stroke=\"none\">18+</text>"],
  };

  /** The SVG for an achievement (a string of our own markup: safe for innerHTML). secret: still hidden, so a question mark. */
  // Tiered cheevos (Collector, Perfectionist, Jack of All Trades): their level, shown as a badge on the icon.
  const TIERS = {
    "collector": "I", "collector-2": "II", "collector-3": "III",
    "perfectionist": "I", "perfectionist-2": "II", "perfectionist-3": "III",
    "jack-of-all-trades": "I", "jack-of-all-trades-2": "II", "jack-of-all-trades-3": "III",
  };

  function featIcon(id, secret = false) {
    const tier = !secret && TIERS[id];
    const drawn = !secret && DRAWN[id];
    if (drawn) {
      return `<svg class="feat-art" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${withTier(drawn[1], tier, 32)}</svg>`;
    }
    const line = LINE[secret ? "question" : id.startsWith("level-") ? "level" : FEAT_LINE[id]] ?? LINE.question;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${withTier(line, tier, 24)}</svg>`;
  }

  /** A tiered cheevo's picture: shrunk towards the top left, its I, II or III at the bottom right. */
  function withTier(picture, tier, size) {
    if (!tier) return picture;
    const font = size * 0.26;
    return `<g transform="scale(0.88)">${picture}</g>`
      + `<text x="${size - 0.3}" y="${size - 0.4}" text-anchor="end" font-family="Georgia, 'Times New Roman', serif" `
      + `font-size="${font}" font-weight="700" letter-spacing="-0.04em" fill="currentColor" stroke="none">${tier}</text>`;
  }

  window.cheevioFeatIcon = featIcon;

  // The foils the unlocked cheevos are drawn in (css: .feat--on .feat-icon), in their card's color: red, purple for hidden ones, gold for rare.
  // In the drawing's own units (24 or 32 across), so a straight line gets its colors too.
  const FOILS = {
    common: ["#ffd0d8", "#ff4d6d", "#aa0030", "#ff9aae"],
    hidden: ["#f0d6ff", "#a974ff", "#5b2bb8", "#e0c2ff"],
    rare: ["#fff3b0", "#e8c15a", "#a8781e", "#fff0a0"],
  };
  const foils = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  foils.setAttribute("aria-hidden", "true");
  foils.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
  foils.innerHTML = `<defs>${Object.entries(FOILS).map(([name, stops]) => `<linearGradient id="foil-${name}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="28" y2="28">`
    + `${stops.map((color, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${color}"/>`).join("")}</linearGradient>`).join("")}</defs>`;
  document.documentElement.append(foils);
})();
