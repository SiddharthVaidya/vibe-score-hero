import axios from "axios";

const API_BASE = `${process.env.REACT_APP_BACKEND_URL}/api`;

export const fetchMatches = async () => {
  const response = await axios.get(`${API_BASE}/matches`);
  return response.data;
};

export const createMatch = async (name, adminPin) => {
  const response = await axios.post(
    `${API_BASE}/matches`,
    { name },
    {
      headers: {
        "x-admin-pin": adminPin,
      },
    },
  );
  return response.data;
};

export const fetchMatchDetails = async (matchId) => {
  const response = await axios.get(`${API_BASE}/matches/${matchId}`);
  return response.data;
};

export const fetchPredictions = async (matchId) => {
  const response = await axios.get(`${API_BASE}/matches/${matchId}/predictions`);
  return response.data;
};

export const updateMatchQuestions = async (matchId, questions, adminPin) => {
  const response = await axios.put(
    `${API_BASE}/matches/${matchId}/questions`,
    { questions },
    {
      headers: {
        "x-admin-pin": adminPin,
      },
    },
  );
  return response.data;
};

export const submitPrediction = async (matchId, payload) => {
  const response = await axios.post(`${API_BASE}/matches/${matchId}/predictions`, payload);
  return response.data;
};

export const finalizeMatch = async (matchId, payload, adminPin) => {
  const response = await axios.post(`${API_BASE}/matches/${matchId}/finalize`, payload, {
    headers: {
      "x-admin-pin": adminPin,
    },
  });
  return response.data;
};

export const fetchResults = async (matchId) => {
  const response = await axios.get(`${API_BASE}/matches/${matchId}/results`);
  return response.data;
};
