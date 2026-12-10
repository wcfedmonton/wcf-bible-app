The phrase search index contains normalized verse text from the Berean Standard Bible (BSB), American Standard Version (ASV), and King James Version (KJV). The [Free Use Bible API](https://bible.helloao.org/docs/reference/translations/simplified.html) supplies the source files. BSB is [dedicated to the public domain](https://berean.bible/). ASV and KJV are historical public-domain texts.

Run `node scripts/generate-phrase-index.mjs` from `code/` with Node 24 to rebuild the index. Deployment uses the committed index and does not download Bible texts.
