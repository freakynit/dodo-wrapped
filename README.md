1. Add your DoDo API (`DODO_API_KEY`) key in `.env` file (create if needed, see `.env.example`).
2. Set `MOCK_DATA` to true in .env to use mock data for testing.
3. Just run the server to start: `npm run server`. No build setup needed.
4. All data is fetched individually corresponding to each entity types (if mocking is false). See `src` folder.
5. Sample responses are in `sample_outputs` folder.

### Todo
1. There is no cross-entity intelligence/insights as of now. This can be added.
