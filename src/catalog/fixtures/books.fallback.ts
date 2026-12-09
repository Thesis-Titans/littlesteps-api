import type { BookItem } from "../types.js";

// Curated early-childhood fallback catalog (ages 0-5) used when Open Library is unreachable.
export const FALLBACK_BOOKS: BookItem[] = [
  {
    id: "OL52987W",
    title: "The Very Hungry Caterpillar",
    authors: ["Eric Carle"],
    coverUrl: "https://covers.openlibrary.org/b/id/7835968-M.jpg",
    subjects: ["Caterpillars", "Counting", "Picture books"],
    ageBands: ["6-11m", "12-23m", "24-35m", "36-47m"]
  },
  {
    id: "OL151798W",
    title: "Goodnight Moon",
    authors: ["Margaret Wise Brown"],
    coverUrl: "https://covers.openlibrary.org/b/id/35556-M.jpg",
    subjects: ["Bedtime", "Stories in rhyme", "Picture books"],
    ageBands: ["0-5m", "6-11m", "12-23m", "24-35m"]
  },
  {
    id: "OL59133W",
    title: "Brown Bear, Brown Bear, What Do You See?",
    authors: ["Bill Martin Jr."],
    coverUrl: "https://covers.openlibrary.org/b/id/12624136-M.jpg",
    subjects: ["Colors", "Animals", "Picture books"],
    ageBands: ["0-5m", "6-11m", "12-23m", "24-35m"]
  },
  {
    id: "OL45804W",
    title: "Where the Wild Things Are",
    authors: ["Maurice Sendak"],
    coverUrl: null,
    subjects: ["Imagination", "Bedtime", "Picture books"],
    ageBands: ["24-35m", "36-47m", "48-59m", "60-71m"]
  },
  {
    id: "OL262421W",
    title: "Dear Zoo",
    authors: ["Rod Campbell"],
    coverUrl: null,
    subjects: ["Animals", "Board books", "Picture books"],
    ageBands: ["0-5m", "6-11m", "12-23m", "24-35m"]
  },
  {
    id: "OL1502544W",
    title: "The Snowy Day",
    authors: ["Ezra Jack Keats"],
    coverUrl: null,
    subjects: ["Weather", "Seasons", "Picture books"],
    ageBands: ["24-35m", "36-47m", "48-59m", "60-71m"]
  },
  {
    id: "OL1812933W",
    title: "Chicka Chicka Boom Boom",
    authors: ["Bill Martin Jr.", "John Archambault"],
    coverUrl: null,
    subjects: ["Alphabet", "Stories in rhyme", "Picture books"],
    ageBands: ["12-23m", "24-35m", "36-47m", "48-59m", "60-71m"]
  },
  {
    id: "OL278731W",
    title: "Pat the Bunny",
    authors: ["Dorothy Kunhardt"],
    coverUrl: null,
    subjects: ["Sensory play", "Board books", "Babies"],
    ageBands: ["0-5m", "6-11m", "12-23m"]
  },
  {
    id: "OL1974615W",
    title: "Guess How Much I Love You",
    authors: ["Sam McBratney"],
    coverUrl: null,
    subjects: ["Family", "Bedtime", "Picture books"],
    ageBands: ["6-11m", "12-23m", "24-35m", "36-47m"]
  },
  {
    id: "OL279638W",
    title: "We're Going on a Bear Hunt",
    authors: ["Michael Rosen"],
    coverUrl: null,
    subjects: ["Animals", "Stories in rhyme", "Picture books"],
    ageBands: ["12-23m", "24-35m", "36-47m", "48-59m", "60-71m"]
  },
  {
    id: "OL3294481W",
    title: "Good Night, Gorilla",
    authors: ["Peggy Rathmann"],
    coverUrl: null,
    subjects: ["Bedtime", "Animals", "Picture books"],
    ageBands: ["6-11m", "12-23m", "24-35m", "36-47m"]
  },
  {
    id: "OL14933414W",
    title: "Press Here",
    authors: ["Hervé Tullet"],
    coverUrl: null,
    subjects: ["Colors", "Counting", "Picture books"],
    ageBands: ["24-35m", "36-47m", "48-59m", "60-71m"]
  },
  {
    id: "OL262371W",
    title: "Moo, Baa, La La La!",
    authors: ["Sandra Boynton"],
    coverUrl: null,
    subjects: ["Animals", "Board books", "Stories in rhyme"],
    ageBands: ["0-5m", "6-11m", "12-23m"]
  },
  {
    id: "OL471512W",
    title: "Blueberries for Sal",
    authors: ["Robert McCloskey"],
    coverUrl: null,
    subjects: ["Family", "Animals", "Picture books"],
    ageBands: ["36-47m", "48-59m", "60-71m"]
  },
  {
    id: "OL45883W",
    title: "Corduroy",
    authors: ["Don Freeman"],
    coverUrl: null,
    subjects: ["Friendship", "Bears", "Picture books"],
    ageBands: ["24-35m", "36-47m", "48-59m", "60-71m"]
  }
];
