import type { PlanIcon } from "./mentor";

/**
 * The topic map (ADR 0142): curated ways into a field, so the planning companion offers the same
 * sound choices however the model happens to phrase things. The model picks from it and adds only
 * where nothing fits. Labels are English; the companion says them in the person's language.
 */
export interface TopicDimension {
  /** What the choice settles, e.g. "area". */
  key: string;
  question: string;
  options: { label: string; hint: string; icon: PlanIcon }[];
}

export interface TopicEntry {
  key: string;
  title: string;
  /** Words (any of the five languages) that bring this entry into the conversation. */
  keywords: string[];
  dimensions: TopicDimension[];
}

export const topicMap: TopicEntry[] = [
  {
    key: "web_development",
    title: "Building websites and web apps",
    keywords: [
      "website",
      "webseite",
      "web site",
      "homepage",
      "web app",
      "webapp",
      "web development",
      "webentwicklung",
      "site web",
      "sitio web",
      "sito web",
      "frontend",
      "backend",
      "fullstack",
      "html",
      "css",
      "javascript",
      "react",
      "php",
    ],
    dimensions: [
      {
        key: "area",
        question: "What do you want to be able to do in the end?",
        options: [
          {
            label: "Design and build pages (frontend)",
            hint: "What people see and click in the browser: layout, styles, interaction.",
            icon: "layout",
          },
          {
            label: "Data, logins and servers (backend)",
            hint: "What runs behind the page: storing data, accounts, interfaces for other programs.",
            icon: "server",
          },
          { label: "A whole web app (fullstack)", hint: "Both: the pages and what runs behind them.", icon: "layers" },
          {
            label: "A site with a builder (no code)",
            hint: "WordPress, Webflow, Wix and the like: assemble and fill instead of programming.",
            icon: "blocks",
          },
          { label: "I don't know yet", hint: "Then we find out together with a few questions.", icon: "question" },
        ],
      },
      {
        key: "purpose",
        question: "What is it for?",
        options: [
          { label: "My own site or portfolio", hint: "Show yourself, your work or a small business.", icon: "star" },
          { label: "A shop or booking", hint: "Sell, take orders or appointments.", icon: "briefcase" },
          { label: "A job as a developer", hint: "Learn it properly enough to work in it.", icon: "rocket" },
          { label: "My studies", hint: "A module, a project or an exam.", icon: "cap" },
          { label: "Just curious", hint: "Understand how the web works.", icon: "puzzle" },
        ],
      },
      {
        key: "frontend_tech",
        question: "Which way to build the pages?",
        options: [
          { label: "HTML and CSS", hint: "The basis of every page; the right start without experience.", icon: "code" },
          { label: "JavaScript", hint: "Makes pages react: menus, forms, content that changes.", icon: "code" },
          {
            label: "Bootstrap or Tailwind",
            hint: "Ready-made styles and components, for a tidy look fast.",
            icon: "palette",
          },
          { label: "React", hint: "The most widely used library for larger web apps.", icon: "layers" },
          {
            label: "Vue or Angular",
            hint: "Alternatives to React; Angular is common in large companies.",
            icon: "layers",
          },
          {
            label: "Recommend something",
            hint: "The companion suggests a path for your goal and level.",
            icon: "question",
          },
        ],
      },
      {
        key: "backend_tech",
        question: "Which language for what runs behind?",
        options: [
          { label: "PHP", hint: "Runs on almost every web host; WordPress and Laravel use it.", icon: "server" },
          {
            label: "JavaScript with Node.js",
            hint: "The same language as in the browser, also on the server.",
            icon: "server",
          },
          { label: "Python (Django or Flask)", hint: "Easy to read; strong for data and AI.", icon: "server" },
          { label: "Java or C#", hint: "Common in large companies and banks.", icon: "briefcase" },
          {
            label: "Recommend something",
            hint: "The companion suggests a path for your goal and level.",
            icon: "question",
          },
        ],
      },
    ],
  },
  {
    key: "data_analysis",
    title: "Working with data",
    keywords: [
      "data",
      "daten",
      "excel",
      "analysis",
      "analyse",
      "dashboard",
      "power bi",
      "sql",
      "statistics",
      "statistik",
      "pandas",
      "données",
      "datos",
      "dati",
    ],
    dimensions: [
      {
        key: "area",
        question: "What do you want to do with data?",
        options: [
          { label: "Spreadsheets (Excel, Sheets)", hint: "Formulas, pivot tables, charts.", icon: "chart" },
          { label: "Reports and dashboards", hint: "Power BI, Tableau and the like.", icon: "chart" },
          { label: "Databases and SQL", hint: "Store data and ask questions of it.", icon: "database" },
          { label: "Programming (Python, R)", hint: "Analyse larger data, automate, statistics.", icon: "code" },
          { label: "I don't know yet", hint: "Then we find out together.", icon: "question" },
        ],
      },
    ],
  },
  {
    key: "ai",
    title: "Artificial intelligence",
    keywords: [
      "ai",
      "ki",
      "künstliche intelligenz",
      "artificial intelligence",
      "chatgpt",
      "prompt",
      "machine learning",
      "ia",
      "intelligence artificielle",
      "inteligencia artificial",
      "intelligenza artificiale",
    ],
    dimensions: [
      {
        key: "area",
        question: "Which side of AI?",
        options: [
          {
            label: "Use AI tools well",
            hint: "Prompts, assistants, AI at work, safely and within the rules.",
            icon: "robot",
          },
          { label: "Understand how AI works", hint: "Models, data, limits, without programming.", icon: "book" },
          { label: "Build with AI", hint: "Programming with models and APIs.", icon: "code" },
          { label: "AI rules and compliance", hint: "AI Act, data protection, responsibilities.", icon: "shield" },
        ],
      },
    ],
  },
  {
    key: "cloud",
    title: "Cloud and IT operations",
    keywords: [
      "cloud",
      "aws",
      "azure",
      "google cloud",
      "server",
      "devops",
      "kubernetes",
      "docker",
      "linux",
      "it-betrieb",
      "nube",
      "nuvola",
    ],
    dimensions: [
      {
        key: "area",
        question: "What do you want to handle?",
        options: [
          { label: "Cloud basics", hint: "What the cloud is, models, costs, vendor-neutral.", icon: "cloud" },
          { label: "A provider in depth", hint: "AWS, Azure or Google Cloud, with certifications.", icon: "cloud" },
          { label: "Containers and DevOps", hint: "Docker, Kubernetes, automated delivery.", icon: "layers" },
          { label: "Linux and servers", hint: "Run and look after servers.", icon: "server" },
        ],
      },
    ],
  },
];

/** The entries a message touches, by their keywords. */
export function topicsFor(text: string): TopicEntry[] {
  const t = ` ${text.toLowerCase()} `;
  return topicMap.filter((e) => e.keywords.some((k) => t.includes(k.length <= 3 ? ` ${k} ` : k)));
}
