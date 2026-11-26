const constants = require('../../shared/constants');
const taskCommentService = require('./task-comment.service');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function listComments(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const data = await taskCommentService.listComments(req.params.taskId, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Comments retrieved successfully', {
      comments: data,
    });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function searchMentions(req, res, handleResponse) {
  try {
    if (!req.user || !req.user.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q || q.length < 1) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'q is required', null);
    }
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const users = await taskCommentService.searchMentionUsers(q, limit);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Users retrieved successfully', { users });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function addComment(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const comment = await taskCommentService.addComment(req.params.taskId, req.body || {}, userId);
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Comment added successfully', comment);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function updateComment(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const out = await taskCommentService.updateComment(
      req.params.taskId,
      req.params.commentId,
      req.body || {},
      userId
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Comment updated successfully', out);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function deleteComment(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const out = await taskCommentService.deleteComment(
      req.params.taskId,
      req.params.commentId,
      userId
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Comment deleted successfully', out);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

module.exports = {
  listComments,
  searchMentions,
  addComment,
  updateComment,
  deleteComment,
};
