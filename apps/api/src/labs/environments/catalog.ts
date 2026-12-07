import type { EnvBaseView, EnvBlockView, EnvResourceClass } from "@academy/contracts";

/**
 * The platform's catalogue of lab environments (ADR 0183): base images and building blocks. They
 * live in code because each comes with a recipe the platform has checked; environments and
 * templates made from them live in the database. Keys are English and stable: a key that changes
 * is a new base or block.
 */

export interface EnvBase extends EnvBaseView {
  /** The lab image it builds on, from infra/lab-images (ADR 0102). */
  from: string;
  /** The smoke test: the toolchain answers in the new image. */
  smoke: string;
  /** Services the base itself brings, started before those of its blocks (the workplace app, ADR 0549). */
  services?: EnvService[];
}

export interface EnvService {
  name: string;
  port: number;
  /** Run once when its data folder under /workspace/.data is still empty. */
  init: string;
  /** Started by the session's supervisor, as the session's user, with its data under /workspace/.data. */
  start: string;
  /** Succeeds once the service takes connections. */
  ready?: string;
  /** Writes the service's data to standard output, for a saved state (ADR 0187). */
  dump?: string;
  /** Reads such a dump from standard input into a fresh service. */
  restore?: string;
}

export interface EnvBlock extends EnvBlockView {
  /** Dockerfile lines for this block, per base key, or for every base it works with ("*"). */
  recipe: Record<string, string[]>;
  services?: EnvService[];
  /** The smoke test: the block is there in the new image. */
  smoke?: string;
}

const apt = (packages: string) =>
  `RUN apt-get update && apt-get install -y --no-install-recommends ${packages} && rm -rf /var/lib/apt/lists/*`;

const webBases = ["php-8.4", "python-3.12", "node-26", "java-25", "go-1.25"];

export const ENV_BASES: EnvBase[] = [
  {
    key: "php-8.4",
    smoke: "php -v",
    title: "PHP 8.4",
    language: "php",
    version: "8.4",
    from: "academy-lab/php:latest",
    preview: { kind: "web-http", port: 8080 },
    actions: { start: "php -S 0.0.0.0:8080 -t $( [ -d public ] && echo public || echo . )", run: "php index.php" },
    tests: ["io", "http"],
    editor: ["php", "html", "css", "javascript", "sql"],
  },
  {
    key: "python-3.12",
    smoke: "python3 --version",
    title: "Python 3.12",
    language: "python",
    version: "3.12",
    from: "academy-lab/python:latest",
    preview: { kind: "none" },
    actions: { run: "python3 main.py" },
    tests: ["io"],
    editor: ["python"],
  },
  {
    key: "node-26",
    smoke: "node --version",
    title: "Node.js 26",
    language: "javascript",
    version: "26",
    from: "academy-lab/javascript:latest",
    preview: { kind: "none" },
    actions: { run: "node main.js" },
    tests: ["io"],
    editor: ["javascript", "typescript", "html", "css"],
  },
  {
    key: "go-1.25",
    smoke: "go version",
    title: "Go 1.25",
    language: "go",
    version: "1.25",
    from: "academy-lab/go:latest",
    preview: { kind: "none" },
    actions: { run: "go run ." },
    tests: ["io"],
    editor: ["go"],
  },
  {
    key: "java-25",
    smoke: "java -version",
    title: "Java 25",
    language: "java",
    version: "25",
    from: "academy-lab/java:latest",
    preview: { kind: "none" },
    actions: { run: "java Main.java" },
    tests: ["io"],
    editor: ["java"],
  },
  {
    key: "powershell-7.4",
    smoke: "pwsh -NoLogo -NoProfile -Command '$PSVersionTable.PSVersion'",
    title: "PowerShell 7.4",
    language: "powershell",
    version: "7.4",
    from: "academy-lab/powershell:latest",
    preview: { kind: "terminal" },
    actions: { run: "pwsh -NoLogo -File main.ps1" },
    tests: ["io"],
    editor: ["powershell"],
  },
  {
    // GnuCOBOL from Debian (ADR 0521): cobc compiles into /tmp, so the project keeps only its sources. Debian's
    // libcob prints a libxml version warning at every start; the run leaves out that line, as the lab node does.
    key: "gnucobol-3.2",
    smoke: "cobc --version",
    title: "GnuCOBOL 3.2",
    language: "cobol",
    version: "3.2",
    from: "academy-lab/cobol:latest",
    preview: { kind: "terminal" },
    actions: {
      run: "cobc -x -O0 -o /tmp/lab-program main.cob && { /tmp/lab-program 2>/tmp/lab-stderr; s=$?; grep -v '^Warning: program compiled against libxml ' /tmp/lab-stderr >&2; exit $s; }",
    },
    tests: ["io"],
    editor: ["cobol"],
  },
  {
    // The workplace lab (ADR 0549): mail, calendar, contacts and files in the browser, with an assistant whose
    // every step shows in its log. One app (infra/lab-images/workplace) serves the page on 8080 and the tools on
    // 127.0.0.1:8081; scenarios are YAML files in the project's scenarios/ folder. Mail never leaves the session.
    key: "workplace-1",
    smoke: "workplace selftest",
    title: "Workplace lab",
    language: "workplace",
    version: "1",
    from: "academy-lab/workplace:latest",
    preview: { kind: "web-http", port: 8080 },
    actions: {
      "scenario-check": "workplace check",
      "scenario-reload": "workplace reload",
      "scenario-next": "workplace next",
      "event-next": "workplace event --next",
      "scenario-result": "workplace checks",
    },
    tests: [],
    editor: ["yaml", "markdown"],
    services: [
      {
        name: "workplace",
        // The tools' port; the page's (8080) is the preview's.
        port: 8081,
        init: "mkdir -p /workspace/.data/workplace",
        start: "workplace serve",
        ready: "workplace ready",
        dump: "workplace dump",
        restore: "workplace restore",
      },
    ],
    modelBridge: true,
  },
];

export const ENV_BLOCKS: EnvBlock[] = [
  {
    key: "sqlite",
    smoke: "sqlite3 --version",
    title: "SQLite",
    kind: "tool",
    bases: ["php-8.4", "python-3.12", "node-26", "go-1.25", "java-25"],
    conflicts: [],
    memoryMb: 0,
    // PHP and Python have SQLite built in; this adds the command line for looking into the file.
    recipe: { "*": [apt("sqlite3")] },
  },
  {
    key: "mariadb",
    smoke: "mariadbd --version",
    title: "MariaDB",
    kind: "service",
    bases: webBases,
    conflicts: [],
    memoryMb: 384,
    recipe: {
      "*": [apt("mariadb-server mariadb-client")],
      "php-8.4": [apt("mariadb-server mariadb-client"), "RUN docker-php-ext-install pdo_mysql mysqli"],
    },
    services: [
      {
        name: "mariadb",
        port: 3306,
        init: "mariadb-install-db --datadir=/workspace/.data/mariadb --auth-root-authentication-method=normal",
        start: "mariadbd --datadir=/workspace/.data/mariadb --socket=/tmp/mysqld.sock --bind-address=127.0.0.1",
        ready: "mariadb-admin --socket=/tmp/mysqld.sock ping",
        dump: "mariadb-dump --socket=/tmp/mysqld.sock --all-databases --single-transaction --routines --events",
        restore: "mariadb --socket=/tmp/mysqld.sock",
      },
    ],
  },
  {
    key: "postgres",
    smoke: "ls /usr/lib/postgresql/*/bin/postgres",
    title: "PostgreSQL",
    kind: "service",
    bases: webBases,
    conflicts: [],
    memoryMb: 256,
    recipe: {
      "*": [apt("postgresql postgresql-client")],
      "php-8.4": [apt("postgresql postgresql-client libpq-dev"), "RUN docker-php-ext-install pdo_pgsql pgsql"],
    },
    services: [
      {
        name: "postgres",
        port: 5432,
        init: "$(ls -d /usr/lib/postgresql/*/bin)/initdb -D /workspace/.data/postgres --auth=trust",
        start:
          "$(ls -d /usr/lib/postgresql/*/bin)/postgres -D /workspace/.data/postgres -k /tmp -c listen_addresses=127.0.0.1",
        ready: "pg_isready -h /tmp",
        dump: "pg_dumpall -h /tmp --clean --if-exists",
        restore: "psql -h /tmp -d postgres -q",
      },
    ],
  },
  {
    key: "redis",
    smoke: "redis-server --version",
    title: "Redis",
    kind: "service",
    bases: webBases,
    conflicts: [],
    memoryMb: 64,
    recipe: { "*": [apt("redis-server")] },
    services: [
      {
        name: "redis",
        port: 6379,
        init: "mkdir -p /workspace/.data/redis",
        start: "redis-server --bind 127.0.0.1 --dir /workspace/.data/redis --save 60 1",
      },
    ],
  },
  {
    key: "composer",
    smoke: "composer --version",
    title: "Composer",
    kind: "tool",
    bases: ["php-8.4"],
    conflicts: [],
    memoryMb: 0,
    recipe: { "php-8.4": [apt("git unzip"), "COPY --from=composer:2.8 /usr/bin/composer /usr/local/bin/composer"] },
  },
  {
    key: "phpunit",
    smoke: "phpunit --version",
    title: "PHPUnit",
    kind: "tool",
    bases: ["php-8.4"],
    conflicts: [],
    memoryMb: 0,
    recipe: {
      "php-8.4": [
        apt("git unzip"),
        "COPY --from=composer:2.8 /usr/bin/composer /usr/local/bin/composer",
        "RUN COMPOSER_HOME=/opt/composer composer global require --no-interaction phpunit/phpunit:^11 && ln -s /opt/composer/vendor/bin/phpunit /usr/local/bin/phpunit",
      ],
    },
  },
  {
    key: "xdebug",
    smoke: "php -m | grep -qi xdebug",
    title: "Xdebug",
    kind: "extension",
    bases: ["php-8.4"],
    conflicts: [],
    memoryMb: 0,
    recipe: {
      "php-8.4": [
        "RUN apt-get update && apt-get install -y --no-install-recommends $PHPIZE_DEPS && pecl install xdebug && docker-php-ext-enable xdebug && rm -rf /var/lib/apt/lists/* /tmp/pear",
      ],
    },
  },
  {
    key: "intl",
    smoke: "php -m | grep -qx intl",
    title: "PHP intl",
    kind: "extension",
    bases: ["php-8.4"],
    conflicts: [],
    memoryMb: 0,
    recipe: { "php-8.4": [apt("libicu-dev"), "RUN docker-php-ext-install intl"] },
  },
  {
    key: "pytest",
    smoke: "python3 -m pytest --version",
    title: "pytest",
    kind: "tool",
    bases: ["python-3.12"],
    conflicts: [],
    memoryMb: 0,
    recipe: { "python-3.12": ["RUN pip install --no-cache-dir pytest==8.3.4"] },
  },
  {
    key: "git",
    smoke: "git --version",
    title: "Git",
    kind: "tool",
    bases: ENV_BASES.map((b) => b.key),
    conflicts: [],
    memoryMb: 0,
    recipe: { "*": [apt("git")] },
  },
];

/** Session sizes; a place is one session of class S or M (§13.3 of the concept). */
export const ENV_RESOURCES: Record<
  EnvResourceClass,
  { cpus: number; memoryMb: number; diskMb: number; places: number }
> = {
  S: { cpus: 1, memoryMb: 1024, diskMb: 2048, places: 1 },
  M: { cpus: 2, memoryMb: 2048, diskMb: 3072, places: 1 },
  L: { cpus: 2, memoryMb: 4096, diskMb: 3072, places: 2 },
};

/** Earlier names of a base, for environments stored with them (Node 22 → 26, ADR 0441). */
const BASE_RENAMED: Record<string, string> = { "node-22": "node-26" };

/**
 * The catalogue as a whole. The one above is the starting stock: the update writes it into the
 * console's tables once (ADR 0493, step K4c), and from then on the console keeps it. The running
 * system works with the one it last read from there (catalog-db.ts), the stock until the tables are.
 */
export interface EnvCatalog {
  bases: EnvBase[];
  /** In the catalogue's order: the order blocks are applied in, so it is part of an image's hash. */
  blocks: EnvBlock[];
  resources: Record<EnvResourceClass, { cpus: number; memoryMb: number; diskMb: number; places: number }>;
  /** Earlier keys of a base → its key now. */
  renamed: Record<string, string>;
}
export const CODE_CATALOG: EnvCatalog = {
  bases: ENV_BASES,
  blocks: ENV_BLOCKS,
  resources: ENV_RESOURCES,
  renamed: BASE_RENAMED,
};

let current: EnvCatalog = CODE_CATALOG;
/** The catalogue the system works with now (the platform's, the same for everyone). */
export const currentCatalog = (): EnvCatalog => current;
/** Set by catalog-db.ts when it read the console's tables. */
export const useCatalog = (catalog: EnvCatalog) => {
  current = catalog;
};

export const envBase = (key: string, cat: EnvCatalog = current) =>
  cat.bases.find((b) => b.key === (cat.renamed[key] ?? key));
export const envBlock = (key: string, cat: EnvCatalog = current) => cat.blocks.find((b) => b.key === key);
