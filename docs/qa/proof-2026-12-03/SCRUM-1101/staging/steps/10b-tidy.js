// The debug picture of the failed 05c attempt was deleted unkept: its entry goes too.
const { st, save } = S;
st.images = st.images.filter((i) => i.name !== 'zz-debug-05c.png');
st.apiWrites = ['POST /api/admin/events 201 (08: the inbox-link party, made through the app\'s own route)', 'DELETE /api/admin/events/:id 204 x3 (10: clean-up)'];
save();
return st.images.length;
