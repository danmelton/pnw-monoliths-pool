import {app} from './app.ts';
import {loadModel} from './toxicity.ts';

// Load the model before taking requests, so the first comment isn't slow.
await loadModel();

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`comment-scanner listening on port ${port}`));
