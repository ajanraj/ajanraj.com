Most AI providers will work through a big pile of requests for up to half the price, if you can wait for the answers. The catch is that each one has its own file format, its own job states and its own way of handing back results.

Batchwork puts them all behind one typed Python interface. Moving a job to another provider is mostly a matter of changing the model name.

## How it works

```mermaid
flowchart TD
accTitle: How a Batchwork job runs
accDescr: Your requests go to Batchwork, which sends them to OpenAI, Anthropic or one of six other providers, and returns the results in one format.
A[Your requests] --> B[Batchwork]
B --> C[OpenAI]
B --> D[Anthropic]
B --> E[Six more]
C --> F[Results in one format]
D --> F
E --> F
```

Submitting a job returns straight away, and the provider works through it in its own time, which can take up to a day. Batchwork can wait for it, or keep track of it in the background and call your server when it is done.

Results can come back in any order, so every answer carries the id of its request.

```python
async with Batchwork() as client:
    job = await client.batch(
        model="openai/gpt-5.6-sol",
        requests=[BatchRequest(custom_id="hello", prompt="Say hello")],
    )
    await job.wait(timeout=3600)

    for result in await job.collect():
        print(result.custom_id, result.text)
```

## What it covers

Text, embeddings, images, image edits, moderation, transcription, translation and video, depending on the provider. You can use it from Python, from the terminal with the `batchwork` command, or through a skill that teaches coding agents how to run it.

## Where it came from

I built it during OpenAI Build Week in July 2026, entirely in Codex with GPT-5.6: the library, the command line tool, the tests and the documentation.
