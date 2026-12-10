// One relief supplies both the particle destinations and the exposed rock faces.
export function elevation(x:number,z:number) {
  const u=x+.13*Math.sin(3.6*z+.9)+.052*Math.cos(8*z-2*x);
  const v=z+.12*Math.sin(4*x-.7)+.05*Math.sin(10*x+2*z);
  const peak=.86*Math.exp(-((u+.10)**2/.52+(v+.35*u)**2/.09));
  const ridge=.58*Math.exp(-((u-.5)**2/.13+(v-.2)**2/.23));
  const spur=.34*Math.exp(-((u+.55)**2/.12+(v-.16)**2/.16));
  const strata=.019*Math.sin(43*x+13*z+2.1*Math.sin(9*z))+.010*Math.cos(71*z-29*x);
  return (peak+ridge+spur)*(1+.065*Math.sin(14*x-9*z)+.028*Math.cos(27*z+8*x)+strata);
}
export function groundPoint(x:number,z:number,aspect:number,height=elevation(x,z)) {
  return [(x*.77+z*.26)*aspect,-.42-z*.38+x*.055+height*.85,z*.64];
}
export function createRelief(gl:WebGL2RenderingContext) {
  let program:WebGLProgram|null=null,buffer:WebGLBuffer|null=null,vao:WebGLVertexArrayObject|null=null,count=0;
  function dispose(){gl.deleteBuffer(buffer);gl.deleteVertexArray(vao);gl.deleteProgram(program);}
  function setup(aspect:number){
    dispose();
    const vertex=gl.createShader(gl.VERTEX_SHADER)!,fragment=gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(vertex,`#version 300 es
      layout(location=0) in vec3 point;layout(location=1) in vec3 material;
      uniform mat4 camera;out vec3 ink;
      void main(){gl_Position=camera*vec4(point,1.);ink=material;}`);
    gl.shaderSource(fragment,`#version 300 es
      precision highp float;in vec3 ink;uniform float reveal;out vec4 color;
      void main(){color=vec4(ink*reveal,1.);}`);
    program=gl.createProgram()!;
    for(const shader of [vertex,fragment]){gl.compileShader(shader);gl.attachShader(program,shader);}
    gl.linkProgram(program);gl.deleteShader(vertex);gl.deleteShader(fragment);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error("Relief shader failed");
    const data:number[]=[];
    const n=92;
    function add(i:number,j:number){
      const x=(i/n-.5)*3.2,z=(j/n-.5)*2.8,h=elevation(x,z);
      const slopeX=(elevation(x+.006,z)-h)/.006,slopeZ=(elevation(x,z+.006)-h)/.006;
      const light=Math.max(0,(-slopeX*.62+slopeZ*.42+.38)/Math.hypot(1,slopeX,slopeZ));
      const level=Math.min(1,h*4)*(.012+.16*light**2);
      data.push(...groundPoint(x,z,aspect,h),level*.87,level*.95,level);
    }
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){add(i,j);add(i+1,j);add(i,j+1);add(i+1,j);add(i+1,j+1);add(i,j+1);}
    count=data.length/6;vao=gl.createVertexArray();gl.bindVertexArray(vao);
    buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
    for(let i=0;i<2;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12);}
    gl.bindVertexArray(null);
  }
  return {setup,dispose,draw(camera:Float32Array,reveal:number){
    if(!program||reveal<=0)return;
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);
    gl.useProgram(program);gl.bindVertexArray(vao);gl.uniformMatrix4fv(gl.getUniformLocation(program,"camera"),false,camera);
    gl.uniform1f(gl.getUniformLocation(program,"reveal"),reveal);gl.drawArrays(gl.TRIANGLES,0,count);
  }};
}
