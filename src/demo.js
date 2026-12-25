export const SAMPLE_A = `{
  "workspace": "Horizon Atlas",
  "version": 4,
  "theme": {
    "name": "Midnight",
    "accent": "ice-blue",
    "density": "compact",
    "motion": true
  },
  "views": [
    {
      "id": "overview",
      "visible": true,
      "widgets": ["activity", "counter"]
    },
    {
      "id": "archive",
      "visible": false,
      "widgets": []
    }
  ],
  "limits": {
    "maxItems": 250,
    "dailyQuota": 9007199254740993,
    "scale": 1.0e2
  },
  "features": {
    "csv": true,
    "share": false,
    "beta": null
  },
  "metadata": {
    "region": "local",
    "doc/type": "synthetic example",
    "display~unit": "items"
  }
}`;
export const SAMPLE_B = `{
  "workspace": "Horizon Atlas",
  "version": 5,
  "theme": {
    "name": "Midnight",
    "accent": "mint",
    "density": "compact",
    "motion": false,
    "contrast": "high"
  },
  "views": [
    {
      "id": "overview",
      "visible": true,
      "widgets": ["activity", "counter", "timeline"]
    },
    {
      "id": "archive",
      "visible": true,
      "widgets": []
    }
  ],
  "limits": {
    "maxItems": 400,
    "dailyQuota": 9007199254740994,
    "scale": 100
  },
  "features": {
    "csv": true,
    "share": false
  },
  "metadata": {
    "region": "local",
    "doc/type": "synthetic example",
    "display~unit": "items"
  }
}`;
