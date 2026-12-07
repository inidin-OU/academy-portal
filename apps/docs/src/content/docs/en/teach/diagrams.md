---
title: "Diagrams"
sidebar:
  order: 14
---

**Where:** Menu → Teach → Diagrams



Mind maps, flowcharts, org charts, concept maps, Kanban boards, fishbones, timelines, funnels, matrices, Venn and onion diagrams and tag boards for your teaching. Unlike a whiteboard, a diagram is made of nodes and the lines between them: you move a node and its lines follow. Every trainer of your organisation sees and edits the diagrams.

## How to

1. The page lists **Your organisation's diagrams**. Click “Start a diagram” at the top (with no diagrams yet, the kinds are shown on the page). In the window, choose a kind: “With example” opens it with a few nodes to write over, “Empty” with none.
2. Select a node to open its info card on the right: text, priority, status, shape, colour, icon, tags and a note. “Add node below” (or Tab) adds one under it, already connected.
3. The library on the left holds shapes and icons: drag them onto the canvas, or click them. With a node selected, clicking an icon gives it that icon.
4. “Add dependency” in the info card, then a click on another node, records that the first node needs the other one first (dashed teal arrow). The info card lists all relations of a node; clicking one jumps there.
5. To connect two nodes, drag from a dot at the edge of one onto the other. Select a line to name it or to switch between branch and arrow.
6. Under “Costs and formula” a node gets its own costs, a budget and a formula such as =SUM(children.cost): it then shows the sum of the nodes below it, through every level. The template “Project costs” starts with such a tree.
7. With nothing selected, the right column shows the total costs, the SmartRules (calculate formulas, mark over budget, show priorities, colour done nodes) and the formulas you can use.
8. Fields, circles, funnel stages and lines lie behind the other nodes as a background (matrix, Venn, onion, funnel, the axis of a timeline, the spine of a fishbone). Select them to rename or resize them.
9. A Kanban board has columns instead of a canvas: drag cards between them, “+ Card” adds one, and the dots on a column rename it, set a WIP limit (more cards show in red) or delete it once it is empty. Clicking a card opens the same info card as a node.
10. Under “Academy content” in the info card a node links courses, Studio recordings, whiteboards and presentations of your organisation; the library's “Academy” tab drags them onto the canvas as nodes of their own. Under “Files” you attach documents (up to 50 MB each), or drop files from your computer onto the canvas.
11. “Present” shows the diagram on the whole screen, without editing: the arrow keys (or the buttons at the bottom) go from the whole diagram through its branches one by one, Esc ends it. “PNG” and “SVG” download the diagram as a picture, made in your browser.
12. To put a diagram in a course, open the course editor: “+ Add item”, type “Diagram”, then choose the diagram. Learners see later changes at once, can open a node's info and download its files, but change nothing. A diagram that is part of a course can't be deleted until it is removed there.
13. Delete removes the selected nodes or lines. Every change is saved after a moment; “Saved” shows next to the name. Click the name to change it (**Name of the diagram**).

:::tip
- Drag the corners of a selected node to resize it. The scroll wheel zooms, dragging the background moves the view.
- The diagram editor is based on React Flow (open source, MIT licence) and runs entirely in your browser and on the Academy's servers.
:::

## The kinds

| Kind | For |
|---|---|
| Mind map | **Collect ideas around a topic** |
| Flowchart | **Steps with decisions** (the example starts with a **Decision?** node) |
| Org chart | **Roles and teams** |
| Concept map | **Terms and how they relate** |
| Kanban board | **Tasks in columns** |
| Fishbone | **Causes of a problem** (the example's bones include **Measurement**) |
| Timeline | **Phases and milestones** |
| Funnel | **Stages that narrow down** |
| Matrix | **Two axes, four fields** (the example: **Effort →** across, with **Quick wins**, **Big projects**, **Fill-ins** and **Put off**) |
| **Venn diagram** | **What areas share** |
| Onion | **Layers from the core outwards** |
| Tag board | **Terms as tags** |
| Project costs | **Costs per node, added up** |

## The info card and the library in detail

- **Colours:** besides the standard ones **Note yellow**, **Light blue**, **Mint**, **Rose** and **Lilac**.
- **Icons:** **No icon**, **Highlight** (a star) and many more; **Search icons** in the library finds one. **Hide library** folds the library away.
- **Shapes:** rectangle, circle, **Capsule** and others.
- **Tags:** type into **Add a tag, then Enter**.
- **Relations:** each line of a node is listed; **Remove this line** deletes it.
- **Costs:** a node with a formula shows its **Calculated value**; a node without a budget says **No budget**. The marks on the canvas say **Within budget**, over budget, or **Formula error** where a formula can't be worked out. The formula list has examples such as **With a 10 % buffer** and **Number of nodes below**.
- **Academy content:** **Link content**, then **Search courses, videos, whiteboards** and choose; **Remove link** takes it off.
- **SmartRules:** e.g. **Colour done nodes green**; **Hide rules** folds the part.
- **Markers:** the legend of **This diagram** explains its priority and status marks.

## Kanban columns

**New column** adds one. The dots on a column open **Column settings**: **Name of the column**, the WIP limit, and **Delete column** (only when it is empty).

## Presenting and courses

**End presentation** (or Esc) ends “Present”. In a lesson of the type “Diagram”, **Open diagrams** opens this page, and **Edit diagram** opens the chosen one.
