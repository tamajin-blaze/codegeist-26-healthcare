import api, { route } from '@forge/api';

const addJiraCommentInternal = async (issueId, commentText) => {
  try {
    const bodyData = {
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{
              text: commentText,
              type: "text"
            }]
          }
        ]
      }
    };
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}/comment`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyData)
    });

    if(response.ok){
      console.log(`Added comment (${commentText.length} chars) to issueId: ${issueId}`);
    }
    else{
      throw new Error(`Jira ${response.status}: ${await response.text()}`);
    }
  }
  catch(error){
    console.log(error);
    throw error;
  }
};

export async function addComment(payload) {
  const issueId = payload.issueId;
  const comment = payload.comment;

  await addJiraCommentInternal(issueId, comment);

  return {success: true, issueId};
}

export async function fetchComments(payload) {
  const issueId = payload.issueId;
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}/comment`, {
    headers: {
      'Accept': 'application/json'
    }
  });
  
  if (!response.ok) {
    throw new Error(`Jira ${response.status}: ${await response.text()}`);
  }

  return response.json();
}
