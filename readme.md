# Plexus Medical – Documentation Portal

## Overview

Plexus Medical is a fictitious medical company for which I created a documentation portal as a demonstration project.

I created the portal using **ClickHelp** and subsequently exported it as a static website.

## Live Demo

[View the Plexus Medical Documentation Portal](https://self-hosted-clickhelp-portal.adymorse.workers.dev/)

## Documentation

The portal contains the following documentation:

- **Clinician Guide** – Documentation aimed at clinicians using the company's products and services.
- **Supervisor Guide** – Documentation aimed at supervisors, covering their specific responsibilities and workflows.
- **Release Notes** – Two sample release notes documenting product updates.

### Single-Sourcing

An important aspect of this project is the use of **single-sourcing techniques**.

The Clinician Guide and Supervisor Guide share content from the same underlying source. Rather than maintaining separate copies of common information, shared content is reused across both guides. This demonstrates how single-sourcing can help maintain consistency, reduce duplication, and simplify documentation maintenance.

## AI Assistant

The project now includes an AI Assistant that uses the Claude API to answer questions using only the portal's documentation, an approach known as "Retrieval-Augmented Generation (RAG)".

### Try it

Click **Ask the AI Assistant** in the bottom right of the screen and ask questions, such as the following:
- How do I override a high severity interaction alert?
- What is new in version 2.0?
- Switch the role to Supervisor, then ask: What are the default alert severity settings?

### How it works

As my portfolio site is hosted on Cloudflare, I set up the AI Assistant backend there too, to keep everything on one platform.

#### Setup

- **Backend:** I used a Python script to split the portal's content into topic-based chunks. I then converted each chunk into an embedding with Cloudflare Workers AI and stored it in a Cloudflare Vectorize index, together with the chunk's text and metadata (guide, title, URL). A Cloudflare Worker connects the widget, the index, and the Claude API.
- **Frontend:** A JavaScript file (`widget.js`) adds the "Ask the AI Assistant" widget to each page when it loads.

#### When a visitor asks a question

1. The visitor clicks **Ask the AI Assistant**, chooses a role (Clinician or Supervisor), and enters a question.
2. The Worker passes the question to a Claude model, which decides what to search for.
3. The Worker runs a semantic search of the index, limited to that role's guide plus the release notes, and gives Claude the full text of the matching topics.
4. Claude writes the answer based on the retrieved topics, and the widget shows links to the source topics.

## File details

Most of this repo is the static site exported from ClickHelp. The AI Assistant consists of the following files.

### Indexing scripts (`ai` folder)

I run these scripts manually when the documentation changes.

| File | Purpose |
|---|---|
| `chunk_portal.py` | Extracts the text from the portal's HTML topics and splits it into chunks with metadata. |
| `chunks.jsonl` | The output of `chunk_portal.py`, with one chunk per line. |
| `embed_portal.py` | Converts the chunks into embeddings and uploads them to the Vectorize index. Can also run test searches from the command line. |

### Cloudflare Worker (`src` folder)

| File | Purpose |
|---|---|
| `index.ts` | The entry point. Receives requests from the widget, validates them, and applies the abuse checks before calling Claude. |
| `agent.ts` | Contains the system prompt and the two tools that Claude can use (search the documentation and read a topic in full), and manages the exchange with the Claude API. |
| `retrieval.ts` | Searches the Vectorize index and limits the results to the visitor's role. |
| `dailycap.ts` | Counts the questions asked each day across the whole site, to cap API costs. |

### Other files for the AI setup

| File | Purpose |
|---|---|
| `widget.js` | The chat widget, including its styles and the Cloudflare Turnstile bot check. |
| `wrangler.jsonc` | The Cloudflare configuration: connects the Worker to the site files, Workers AI, and the Vectorize index, and sets the usage limits. |
| `.assetsignore` | Lists the files that must not be published on the live site, such as source code and scripts. |
| `api.md` | Reference documentation for the [chat API](api.md). |

### Standard project files

These files are typical of any TypeScript project on Cloudflare. They support development and deployment, and contain no assistant logic.

| File | Purpose |
|---|---|
| `package.json` | Lists the development tools the project needs: Wrangler (Cloudflare's command-line tool) and TypeScript. |
| `package-lock.json` | Records the exact versions of those tools and their dependencies. Generated automatically. |
| `tsconfig.json` | The TypeScript settings used to check the code in `src`. |
| `worker-configuration.d.ts` | Describes the Cloudflare services available to the Worker, so that the editor can catch coding errors. Generated by Wrangler. |

API keys are stored as Cloudflare secrets, not in this repo.