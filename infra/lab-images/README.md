# Lab images

One image per lab language (ADR 0102): the templates the platform starts with. The portal's update
puts them into the console's database once (`lab-templates-cli`, ADR 0493); from there the operator
keeps them under Admin console → Lab → Images, and each lab node builds the ones assigned to it as
`academy-lab/<language>:latest` and runs every lab run in a fresh container of it under gVisor (the
lab node's repository, Academy-lab-node, ADR 0497).

Every image needs `sh`, `tar`, `timeout`, `head` and `date` (coreutils) for the wrapper that unpacks
the learner's files and packs the results, and a `/work` folder anyone may write to. Runs have no
network, so libraries a course needs go into the image here, never at run time.

The PHP image also serves a project's pages: a run with page requests starts PHP's built-in web
server on the container's own loopback (`127.0.0.1:8080`) and asks it for each page (ADR 0177).

The COBOL image is GnuCOBOL 3.2 from Debian (`gnucobol3`, its version fixed in the Dockerfile, ADR 0521). A run
compiles the program with `cobc -x` into `/tmp` and runs it; gcc comes with the package. Debian's libcob prints a
libxml version warning when a program starts; the lab node leaves that one line out of standard error.

The workplace image is the workplace lab's app (ADR 0549): mail, calendar, contacts, files and an assistant in one
Node process with SQLite, its page on 8080 and its tools on 127.0.0.1:8081, and scenario templates in `scenarios/`.
Its packages are `yaml` (the version in the portal's lockfile) and, for the LangGraph agent H6, `@langchain/langgraph`,
`@langchain/core`, `@langchain/openai` and `zod` as the owner approved them (ADR 0555); every package of the tree is
pinned with its checksum in `package-lock.json`. Its container test (`infra/ci/lab-tests/workplace.mjs`) runs in the
built image without network in the workflow *Lab recipes*.

## Built on the nodes

No CI builds these images for servers, and no server of the portal builds them. A lab node builds the
version of an image assigned to it, runs its smoke test under gVisor without network and runs it once
that passed (ADR 0493). Every `FROM` names its base image by digest. A pull request that changes a
folder builds it as a test (the workflow *Lab recipes*, `infra/ci/lab-recipes.sh`). To raise a base
image: its new digest in the `FROM` line (`node scripts/check-pins.mjs` shows which have moved); the
next update offers the newer template in the console, which never overwrites the operator's version.
